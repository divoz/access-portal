import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PermissionService } from '../access/permission.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/api-error.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  hardChecks,
  HARD_CHECK_LEVEL_SELECT,
  HARD_CHECK_REQUESTER_SELECT,
} from './hard-checks.js';
import { requestVisibleTo } from './request-scope.js';
import { statusesThatCanMoveTo } from './request-status.js';
import {
  encodeCursor,
  type ListMineQuery,
  type SubmitRequestInput,
} from './requests.schemas.js';

// What every response about a request contains (POST, cancel, /mine items).
const SUMMARY_SELECT = {
  id: true,
  number: true,
  status: true,
  reviewStatus: true,
  durationDays: true,
  createdAt: true,
  accessLevel: {
    select: {
      id: true,
      key: true,
      name: true,
      riskLevel: true,
      system: { select: { id: true, key: true, name: true } },
    },
  },
  decision: { select: { outcome: true, comment: true } },
} satisfies Prisma.AccessRequestSelect;

// The request's grant, once approved. Clients derive Active, Expired or
// Revoked from it; null for a request that was never approved.
const GRANT_SELECT = {
  select: {
    id: true,
    number: true,
    grantedAt: true,
    expiresAt: true,
    revokedAt: true,
    revokeReason: true,
  },
} satisfies Prisma.AccessGrantDefaultArgs;

// GET /requests/mine items: the summary plus the grant.
const MINE_SELECT = {
  ...SUMMARY_SELECT,
  grant: GRANT_SELECT,
} satisfies Prisma.AccessRequestSelect;

// GET /requests/:id adds what an approver needs to judge the request.
export const DETAIL_SELECT = {
  ...SUMMARY_SELECT,
  grant: GRANT_SELECT,
  justification: true,
  rowVersion: true,
  requester: { select: { id: true, name: true, jobTitle: true } },
  accessLevel: {
    select: {
      ...SUMMARY_SELECT.accessLevel.select,
      requiresSecuritySignoff: true,
    },
  },
  decision: {
    select: {
      outcome: true,
      comment: true,
      createdAt: true,
      approver: { select: { name: true } },
    },
  },
} satisfies Prisma.AccessRequestSelect;

type SummaryRow = Prisma.AccessRequestGetPayload<{
  select: typeof SUMMARY_SELECT;
}>;
type MineRow = Prisma.AccessRequestGetPayload<{
  select: typeof MINE_SELECT;
}>;
type DetailRow = Prisma.AccessRequestGetPayload<{
  select: typeof DETAIL_SELECT;
}>;

function toSummary(r: SummaryRow) {
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    reviewStatus: r.reviewStatus,
    durationDays: r.durationDays,
    createdAt: r.createdAt,
    system: { id: r.accessLevel.system.id, name: r.accessLevel.system.name },
    level: {
      id: r.accessLevel.id,
      name: r.accessLevel.name,
      riskLevel: r.accessLevel.riskLevel,
    },
    decision: r.decision
      ? { outcome: r.decision.outcome, comment: r.decision.comment }
      : null,
  };
}

function toMine(r: MineRow) {
  return { ...toSummary(r), grant: r.grant };
}

export function toDetail(r: DetailRow) {
  return {
    ...toSummary(r),
    grant: r.grant,
    justification: r.justification,
    rowVersion: r.rowVersion,
    requester: r.requester,
    level: {
      id: r.accessLevel.id,
      name: r.accessLevel.name,
      riskLevel: r.accessLevel.riskLevel,
      requiresSecuritySignoff: r.accessLevel.requiresSecuritySignoff,
    },
    decision: r.decision
      ? {
          outcome: r.decision.outcome,
          comment: r.decision.comment,
          approverName: r.decision.approver.name,
          createdAt: r.decision.createdAt,
        }
      : null,
  };
}

/** Audit metadata, in the seed's shape. Never the justification. */
export const auditMetadata = (r: SummaryRow) => ({
  request: `REQ-${r.number}`,
  level: `${r.accessLevel.system.key}/${r.accessLevel.key}`,
  durationDays: r.durationDays,
});

/**
 * True only for a unique violation of access_requests_one_pending_per_user_level.
 * Prisma reports the columns, not the index name; that partial index is the
 * only unique index on exactly (requester_id, access_level_id). Any other
 * unique violation is not a duplicate request and is re-thrown.
 */
export function isPendingDuplicate(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002' ||
    error.meta?.modelName !== 'AccessRequest'
  ) {
    return false;
  }
  const target = error.meta.target;
  return (
    Array.isArray(target) &&
    target.length === 2 &&
    target[0] === 'requester_id' &&
    target[1] === 'access_level_id'
  );
}

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly access: PermissionService,
  ) {}

  /**
   * Checks the business rules (422) and writes the request, its outbox row and
   * its audit event in one transaction. A second pending request for the same
   * level fails on the partial unique index and becomes a 409.
   */
  async submit(userId: string, input: SubmitRequestInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const level = await tx.accessLevel.findUnique({
          where: { id: input.accessLevelId },
          select: HARD_CHECK_LEVEL_SELECT,
        });
        if (!level) {
          throw new ApiError(
            422,
            'ACCESS_LEVEL_UNAVAILABLE',
            'This access level is not available to request.',
          );
        }
        const requester = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: HARD_CHECK_REQUESTER_SELECT,
        });
        // Submit-stage rules only; whether the user already holds the level
        // is checked at approval.
        const [blocker] = hardChecks(
          {
            level,
            requester,
            durationDays: input.durationDays,
            hasActiveGrant: false,
          },
          'submit',
        );
        if (blocker) throw new ApiError(422, blocker.code, blocker.message);

        const created = await tx.accessRequest.create({
          data: {
            requesterId: userId,
            accessLevelId: input.accessLevelId,
            justification: input.justification,
            durationDays: input.durationDays,
            status: 'pending',
            reviewStatus: 'queued',
          },
          select: SUMMARY_SELECT,
        });
        await this.outbox.enqueue(tx, 'request.created', {
          requestId: created.id,
          number: created.number,
        });
        await this.audit.record(
          {
            actorType: 'user',
            actorId: userId,
            action: 'request.created',
            targetType: 'access_request',
            targetId: created.id,
            metadata: auditMetadata(created),
          },
          tx,
        );
        return toSummary(created);
      });
    } catch (error) {
      if (!isPendingDuplicate(error)) throw error;
    }

    // The transaction has rolled back. Postgres aborts a transaction after a
    // failed statement, so this lookup can only run here, outside it.
    const existing = await this.prisma.accessRequest.findFirst({
      where: {
        requesterId: userId,
        accessLevelId: input.accessLevelId,
        status: 'pending',
      },
      select: { id: true, number: true },
    });
    throw new ApiError(
      409,
      'DUPLICATE_PENDING_REQUEST',
      'You already have a pending request for this access level.',
      // Gone already (cancelled in between): the 409 stands, without details.
      existing
        ? { requestId: existing.id, number: existing.number }
        : undefined,
    );
  }

  /** The caller's own requests, newest first, by keyset pagination. */
  async listMine(userId: string, { cursor, limit }: ListMineQuery) {
    const rows = await this.prisma.accessRequest.findMany({
      where: {
        requesterId: userId,
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, number: { lt: cursor.number } },
          ],
        }),
      },
      // number breaks ties between rows created in the same millisecond.
      orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
      take: limit + 1,
      select: MINE_SELECT,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      requests: page.map(toMine),
      nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
    };
  }

  /** One request, if it is inside the caller's scope; otherwise 404. */
  async findVisible(userId: string, id: string) {
    const { permissions } = await this.access.forUser(userId);
    const row = await this.prisma.accessRequest.findFirst({
      where: { AND: [{ id }, requestVisibleTo(userId, permissions)] },
      select: DETAIL_SELECT,
    });
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    return toDetail(row);
  }

  /**
   * One conditional update: only the requester's own request, only from a
   * status the transition rule allows. The audit event is in the same
   * transaction.
   */
  async cancel(userId: string, id: string) {
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.accessRequest.updateMany({
        where: {
          id,
          requesterId: userId,
          status: { in: statusesThatCanMoveTo('cancelled') },
        },
        // Every status change bumps row_version (optimistic locking, step 6).
        data: { status: 'cancelled', rowVersion: { increment: 1 } },
      });
      if (count === 0) return null;
      const row = await tx.accessRequest.findUniqueOrThrow({
        where: { id },
        select: SUMMARY_SELECT,
      });
      await this.audit.record(
        {
          actorType: 'user',
          actorId: userId,
          action: 'request.cancelled',
          targetType: 'access_request',
          targetId: row.id,
          metadata: auditMetadata(row),
        },
        tx,
      );
      return toSummary(row);
    });
    if (cancelled) return cancelled;

    // Nothing changed: tell "not yours or missing" (404) from "yours, but no
    // longer pending" (409). Still scoped to the caller.
    const mine = await this.prisma.accessRequest.findFirst({
      where: { id, requesterId: userId },
      select: { id: true },
    });
    if (!mine) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    throw new ApiError(
      409,
      'REQUEST_NOT_PENDING',
      'Only a pending request can be cancelled.',
    );
  }
}
