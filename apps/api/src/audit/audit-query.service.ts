import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { auditFilterToWhere } from './audit-filter.js';
import { encodeAuditCursor, type AuditEventsQuery } from './audit.schemas.js';

/** Reads the audit log for GET /admin/audit-events (audit:read). */
@Injectable()
export class AuditQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page, newest first. Two queries: the events, then the names of the
   * page's actors. actor_id has no foreign key, so an actor whose user row is
   * gone comes back as { id, name: null }; no actor_id (system, anonymous)
   * comes back as null.
   */
  async list({ cursor, limit, ...filters }: AuditEventsQuery) {
    const rows = await this.prisma.auditEvent.findMany({
      where: {
        AND: [
          auditFilterToWhere(filters),
          cursor
            ? {
                OR: [
                  { occurredAt: { lt: cursor.occurredAt } },
                  { occurredAt: cursor.occurredAt, id: { lt: cursor.id } },
                ],
              }
            : {},
        ],
      },
      // id breaks ties between events of the same transaction (same now()).
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        occurredAt: true,
        actorType: true,
        actorId: true,
        action: true,
        targetType: true,
        targetId: true,
        metadata: true,
      },
    });
    const page = rows.slice(0, limit);

    const actorIds = [
      ...new Set(page.flatMap((e) => (e.actorId ? [e.actorId] : []))),
    ];
    const names = new Map(
      actorIds.length === 0
        ? []
        : (
            await this.prisma.user.findMany({
              where: { id: { in: actorIds } },
              select: { id: true, name: true },
            })
          ).map((u) => [u.id, u.name]),
    );

    const last = page.at(-1);
    return {
      events: page.map(({ actorId, ...e }) => ({
        id: e.id,
        occurredAt: e.occurredAt,
        actorType: e.actorType,
        actor: actorId
          ? { id: actorId, name: names.get(actorId) ?? null }
          : null,
        action: e.action,
        targetType: e.targetType,
        targetId: e.targetId,
        metadata: e.metadata,
      })),
      nextCursor: rows.length > limit && last ? encodeAuditCursor(last) : null,
    };
  }
}
