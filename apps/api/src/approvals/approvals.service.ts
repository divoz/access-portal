import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type RequestStatus } from '@prisma/client';
import { PermissionService } from '../access/permission.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/api-error.js';
import {
  activeGrantWhere,
  closeExpiredGrants,
} from '../grants/expire-grants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ALREADY_HAS_ACCESS,
  hardChecks,
  HARD_CHECK_LEVEL_SELECT,
  HARD_CHECK_REQUESTER_SELECT,
  type Blocker,
  type HardCheckFacts,
} from '../requests/hard-checks.js';
import { statusesThatCanMoveTo } from '../requests/request-status.js';
import {
  auditMetadata,
  DETAIL_SELECT,
  toDetail,
} from '../requests/requests.service.js';
import { decidableBy, decisionLookup } from './decision-scope.js';
import type { DecisionInput } from './decision.schemas.js';
import { assertNotSelfApproval, SelfApprovalError } from './self-approval.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// What the hard checks need, plus the ids to find an active grant.
const CHECKED_SELECT = {
  id: true,
  requesterId: true,
  accessLevelId: true,
  durationDays: true,
  status: true,
  rowVersion: true,
  requester: { select: { ...HARD_CHECK_REQUESTER_SELECT, managerId: true } },
  accessLevel: { select: HARD_CHECK_LEVEL_SELECT },
} satisfies Prisma.AccessRequestSelect;

// One item of GET /approvals: what the approver needs to judge the request.
const QUEUE_SELECT = {
  ...CHECKED_SELECT,
  number: true,
  createdAt: true,
  justification: true,
  reviewStatus: true,
  requester: {
    select: {
      ...CHECKED_SELECT.requester.select,
      id: true,
      name: true,
      jobTitle: true,
      startedAt: true,
      team: { select: { name: true } },
    },
  },
  accessLevel: {
    select: {
      ...HARD_CHECK_LEVEL_SELECT,
      id: true,
      name: true,
      riskLevel: true,
      system: { select: { id: true, name: true, active: true } },
    },
  },
} satisfies Prisma.AccessRequestSelect;

type CheckedRow = Prisma.AccessRequestGetPayload<{
  select: typeof CHECKED_SELECT;
}>;
type QueueRow = Prisma.AccessRequestGetPayload<{
  select: typeof QUEUE_SELECT;
}>;

const factsOf = (r: CheckedRow, hasActiveGrant: boolean): HardCheckFacts => ({
  level: r.accessLevel,
  requester: r.requester,
  durationDays: r.durationDays,
  hasActiveGrant,
});

/** 422 for a failed approval: the first blocker's code, and all of them. */
function blockedError(blockers: Blocker[]): ApiError {
  const [first] = blockers;
  return new ApiError(422, first.code, first.message, { blockers });
}

/**
 * Why a decision can't apply to a request in this state, or null if it can.
 * Status first: a decided request also has a new version, and "already
 * decided" is the more useful answer.
 */
function conflict(
  status: RequestStatus,
  rowVersion: number,
  expectedVersion: number,
): ApiError | null {
  if (status === 'approved' || status === 'rejected') {
    return new ApiError(
      409,
      'ALREADY_DECIDED',
      'This request has already been decided.',
    );
  }
  if (status !== 'pending') {
    return new ApiError(
      409,
      'REQUEST_NOT_PENDING',
      'Only a pending request can be decided.',
    );
  }
  if (rowVersion !== expectedVersion) {
    return new ApiError(
      409,
      'STALE_VERSION',
      'This request has changed since you loaded it. Reload and try again.',
    );
  }
  return null;
}

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found.');

/**
 * True only for a unique violation of access_grants_one_active_per_user_level,
 * the only unique index on exactly (user_id, access_level_id). A backstop: the
 * hard checks already refuse an approval while a grant is active.
 */
function isActiveGrantConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002' ||
    error.meta?.modelName !== 'AccessGrant'
  ) {
    return false;
  }
  const target = error.meta.target;
  return (
    Array.isArray(target) &&
    target.length === 2 &&
    target[0] === 'user_id' &&
    target[1] === 'access_level_id'
  );
}

@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: PermissionService,
  ) {}

  /**
   * GET /approvals: pending requests the caller may decide, oldest first,
   * each with its hard-check blockers. Not paginated in v1 (step 6).
   */
  async queue(userId: string) {
    const { permissions } = await this.access.forUser(userId);
    const now = new Date();
    const rows = await this.prisma.accessRequest.findMany({
      where: { AND: [{ status: 'pending' }, decidableBy(userId, permissions)] },
      orderBy: [{ createdAt: 'asc' }, { number: 'asc' }],
      select: QUEUE_SELECT,
    });

    // One query for every (requester, level) pair in the queue.
    const held = new Set<string>();
    if (rows.length > 0) {
      const grants = await this.prisma.accessGrant.findMany({
        where: {
          AND: [
            activeGrantWhere(now),
            {
              OR: rows.map((r) => ({
                userId: r.requesterId,
                accessLevelId: r.accessLevelId,
              })),
            },
          ],
        },
        select: { userId: true, accessLevelId: true },
      });
      for (const g of grants) held.add(`${g.userId}:${g.accessLevelId}`);
    }

    return {
      requests: rows.map((r) =>
        toQueueItem(
          r,
          hardChecks(
            factsOf(r, held.has(`${r.requesterId}:${r.accessLevelId}`)),
            'approve',
          ),
        ),
      ),
    };
  }

  /**
   * POST /requests/:id/decision. Everything in one transaction: the
   * conditional status update, the decision, closing expired grants, the new
   * grant and the audit events. A blocked self-approval is audited after the
   * rollback, so the event survives it.
   */
  async decide(userId: string, id: string, input: DecisionInput) {
    const { permissions } = await this.access.forUser(userId);
    try {
      return await this.prisma.$transaction((tx) =>
        this.decideIn(tx, userId, permissions, id, input),
      );
    } catch (error) {
      if (error instanceof SelfApprovalError) {
        await this.recordSelfApprovalBlocked(userId, id);
      } else if (isActiveGrantConflict(error)) {
        throw blockedError([ALREADY_HAS_ACCESS]);
      }
      throw error;
    }
  }

  private async decideIn(
    tx: Prisma.TransactionClient,
    userId: string,
    permissions: readonly string[],
    id: string,
    input: DecisionInput,
  ) {
    const now = new Date();

    // 0. Lock the request row for the rest of the transaction, so two
    //    decisions on it run one after the other. The second waits here until
    //    the first commits; under READ COMMITTED every later statement then
    //    sees the first's result, so step 3 answers 409, never step 4's 422
    //    (ALREADY_HAS_ACCESS from the winner's new grant). Locks by id only:
    //    the scope check is step 1. A missing id locks nothing and gets a 404
    //    there. The conditional update in step 5 stays as the backstop.
    await tx.$queryRaw`SELECT 1 FROM "access_requests" WHERE "id" = ${id}::uuid FOR UPDATE`;

    // 1. Find it inside the caller's scope (or their own request). Else 404.
    //    Read inside the lock, so status and rowVersion are current.
    const row = await tx.accessRequest.findFirst({
      where: { AND: [{ id }, decisionLookup(userId, permissions)] },
      select: CHECKED_SELECT,
    });
    if (!row) throw notFound();

    // 2. Never your own request: 403.
    assertNotSelfApproval(userId, row.requesterId);

    // 3. Still pending, and the version the approver saw: else 409.
    const stale = conflict(row.status, row.rowVersion, input.rowVersion);
    if (stale) throw stale;

    // 4. Approving only: the hard checks (422). Rejecting is always allowed.
    if (input.outcome === 'approved') {
      const active = await tx.accessGrant.findFirst({
        where: {
          userId: row.requesterId,
          accessLevelId: row.accessLevelId,
          ...activeGrantWhere(now),
        },
        select: { id: true },
      });
      const blockers = hardChecks(factsOf(row, active !== null), 'approve');
      if (blockers.length > 0) throw blockedError(blockers);
    }

    // 5. One conditional update. Version, status and scope are checked again
    //    by the database, so a concurrent decision, cancel or manager change
    //    makes it match nothing.
    const { count } = await tx.accessRequest.updateMany({
      where: {
        AND: [
          {
            id,
            rowVersion: input.rowVersion,
            status: { in: statusesThatCanMoveTo(input.outcome) },
          },
          decidableBy(userId, permissions),
        ],
      },
      data: { status: input.outcome, rowVersion: { increment: 1 } },
    });
    if (count === 0) {
      const current = await tx.accessRequest.findUnique({
        where: { id },
        select: { status: true, rowVersion: true },
      });
      throw (
        (current &&
          conflict(current.status, current.rowVersion, input.rowVersion)) ??
        notFound()
      );
    }

    await tx.decision.create({
      data: {
        requestId: id,
        approverId: userId,
        outcome: input.outcome,
        comment: input.comment,
      },
    });

    let grant: {
      id: string;
      number: number;
      grantedAt: Date;
      expiresAt: Date;
    } | null = null;
    if (input.outcome === 'approved') {
      // Expired grants still hold the one-active-grant index until revoked.
      await closeExpiredGrants(tx, this.audit, now, {
        userId: row.requesterId,
        accessLevelId: row.accessLevelId,
      });
      grant = await tx.accessGrant.create({
        data: {
          requestId: id,
          userId: row.requesterId,
          accessLevelId: row.accessLevelId,
          grantedAt: now,
          // From the decision, not from when the request was made.
          expiresAt: new Date(now.getTime() + row.durationDays * DAY_MS),
        },
        select: { id: true, number: true, grantedAt: true, expiresAt: true },
      });
    }

    const decided = await tx.accessRequest.findUniqueOrThrow({
      where: { id },
      select: DETAIL_SELECT,
    });
    await this.audit.record(
      {
        actorType: 'user',
        actorId: userId,
        action: `decision.${input.outcome}`,
        targetType: 'access_request',
        targetId: id,
        metadata: {
          ...auditMetadata(decided),
          comment: input.comment,
          // "unmanaged": an admin deciding for someone with no manager.
          route: row.requester.managerId === null ? 'unmanaged' : 'manager',
        },
      },
      tx,
    );
    if (grant) {
      const meta = auditMetadata(decided);
      await this.audit.record(
        {
          actorType: 'system',
          action: 'grant.created',
          targetType: 'access_grant',
          targetId: grant.id,
          metadata: {
            grant: `GRANT-${grant.number}`,
            request: meta.request,
            user: decided.requester.name,
            level: meta.level,
            expiresAt: grant.expiresAt.toISOString(),
          },
        },
        tx,
      );
    }

    return { request: toDetail(decided), grant };
  }

  /**
   * Audits a blocked self-approval, outside the (rolled back) transaction.
   * Never throws, like PermissionService.recordDenied: if the write fails,
   * the error is logged and the 403 still stands.
   */
  private async recordSelfApprovalBlocked(userId: string, requestId: string) {
    try {
      await this.audit.record({
        actorType: 'user',
        actorId: userId,
        action: 'decision.self_approval_blocked',
        targetType: 'access_request',
        targetId: requestId,
      });
    } catch (error) {
      this.logger.error(
        `Could not record decision.self_approval_blocked for ${requestId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

function toQueueItem(r: QueueRow, blockers: Blocker[]) {
  return {
    id: r.id,
    number: r.number,
    createdAt: r.createdAt,
    requester: {
      id: r.requester.id,
      name: r.requester.name,
      jobTitle: r.requester.jobTitle,
      team: r.requester.team.name,
      employmentType: r.requester.employmentType,
      startedAt: r.requester.startedAt,
    },
    system: { id: r.accessLevel.system.id, name: r.accessLevel.system.name },
    level: {
      id: r.accessLevel.id,
      name: r.accessLevel.name,
      riskLevel: r.accessLevel.riskLevel,
      requiresSecuritySignoff: r.accessLevel.requiresSecuritySignoff,
    },
    durationDays: r.durationDays,
    justification: r.justification,
    reviewStatus: r.reviewStatus,
    rowVersion: r.rowVersion,
    blockers,
  };
}
