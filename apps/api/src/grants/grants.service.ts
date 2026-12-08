import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { activeGrantWhere } from './expire-grants.js';
import type { RevokeGrantInput } from './grants.schemas.js';

const GRANT_SELECT = {
  id: true,
  number: true,
  grantedAt: true,
  expiresAt: true,
  revokedAt: true,
  revokeReason: true,
  user: { select: { name: true } },
  accessLevel: {
    select: {
      id: true,
      key: true,
      name: true,
      riskLevel: true,
      system: { select: { id: true, key: true, name: true } },
    },
  },
} satisfies Prisma.AccessGrantSelect;

type GrantRow = Prisma.AccessGrantGetPayload<{ select: typeof GRANT_SELECT }>;

function toGrant(g: GrantRow) {
  return {
    id: g.id,
    number: g.number,
    system: { id: g.accessLevel.system.id, name: g.accessLevel.system.name },
    level: {
      id: g.accessLevel.id,
      name: g.accessLevel.name,
      riskLevel: g.accessLevel.riskLevel,
    },
    grantedAt: g.grantedAt,
    expiresAt: g.expiresAt,
  };
}

@Injectable()
export class GrantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The caller's grants in force (not revoked, not expired), soonest expiry first. */
  async listMine(userId: string) {
    const rows = await this.prisma.accessGrant.findMany({
      where: { userId, ...activeGrantWhere(new Date()) },
      orderBy: [{ expiresAt: 'asc' }, { number: 'asc' }],
      select: GRANT_SELECT,
    });
    return { grants: rows.map(toGrant) };
  }

  /**
   * One conditional update (only a grant not yet revoked) and its audit event,
   * in one transaction. Already revoked: 409. Unknown: 404. An expired grant
   * the expiry job hasn't closed yet can still be revoked by hand.
   */
  async revoke(userId: string, id: string, { reason }: RevokeGrantInput) {
    const revoked = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.accessGrant.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: reason },
      });
      if (count === 0) return null;
      const grant = await tx.accessGrant.findUniqueOrThrow({
        where: { id },
        select: GRANT_SELECT,
      });
      await this.audit.record(
        {
          actorType: 'user',
          actorId: userId,
          action: 'grant.revoked',
          targetType: 'access_grant',
          targetId: id,
          metadata: {
            grant: `GRANT-${grant.number}`,
            user: grant.user.name,
            level: `${grant.accessLevel.system.key}/${grant.accessLevel.key}`,
            reason,
          },
        },
        tx,
      );
      return grant;
    });
    if (revoked) {
      return {
        grant: {
          ...toGrant(revoked),
          revokedAt: revoked.revokedAt,
          revokeReason: revoked.revokeReason,
        },
      };
    }

    const exists = await this.prisma.accessGrant.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    throw new ApiError(
      409,
      'GRANT_ALREADY_REVOKED',
      'This grant has already been revoked.',
    );
  }
}
