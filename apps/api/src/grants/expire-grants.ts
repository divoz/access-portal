import type { Prisma } from '@prisma/client';
import type { AuditService } from '../audit/audit.service.js';

/**
 * The one rule for ending expired grants (system design, steps 4 and 13):
 * a grant whose expires_at has passed and that isn't revoked yet gets
 * revoked_at = now and revoke_reason = 'expired', and a grant.expired audit
 * event (actor: system). Idempotent: a grant already revoked is left alone.
 *
 * Used before a new grant is created (so the one-active-grant index doesn't
 * block it) and, in slice 6, by the expiry job. `where` narrows the grants,
 * for example to one user and level. Run it inside the caller's transaction.
 */
export async function closeExpiredGrants(
  tx: Prisma.TransactionClient,
  audit: AuditService,
  now: Date,
  where: Prisma.AccessGrantWhereInput = {},
): Promise<number> {
  const expired = await tx.accessGrant.findMany({
    where: { AND: [where, { revokedAt: null, expiresAt: { lte: now } }] },
    select: {
      id: true,
      number: true,
      user: { select: { name: true } },
      accessLevel: { select: { key: true, system: { select: { key: true } } } },
    },
  });
  let closed = 0;
  for (const grant of expired) {
    // Conditional, so a grant someone revoked in the meantime keeps its reason.
    const { count } = await tx.accessGrant.updateMany({
      where: { id: grant.id, revokedAt: null },
      data: { revokedAt: now, revokeReason: 'expired' },
    });
    if (count === 0) continue;
    closed += 1;
    await audit.record(
      {
        actorType: 'system',
        action: 'grant.expired',
        targetType: 'access_grant',
        targetId: grant.id,
        metadata: {
          grant: `GRANT-${grant.number}`,
          user: grant.user.name,
          level: `${grant.accessLevel.system.key}/${grant.accessLevel.key}`,
          reason: 'expired',
        },
      },
      tx,
    );
  }
  return closed;
}

/** A grant that is in force: not revoked and not yet expired. */
export const activeGrantWhere = (now: Date): Prisma.AccessGrantWhereInput => ({
  revokedAt: null,
  expiresAt: { gt: now },
});
