import { z } from 'zod';
import { cursorCodec } from '../common/cursor.js';

/**
 * Position after the last row of a page of GET /admin/audit-events. Audit
 * events have no `number`, and every event written in one transaction shares
 * the same occurred_at (Postgres now() is the transaction's start time), so
 * the id breaks ties. The id is the last row of the page the caller just
 * received, so it reveals nothing new.
 */
export interface AuditCursor {
  occurredAt: Date;
  id: string;
}

const auditCursor = cursorCodec(
  z
    .object({ o: z.iso.datetime(), i: z.uuid() })
    .strict()
    .transform(({ o, i }): AuditCursor => ({ occurredAt: new Date(o), id: i })),
);

export const encodeAuditCursor = ({ occurredAt, id }: AuditCursor): string =>
  auditCursor.encode({ o: occurredAt.toISOString(), i: id });

/**
 * A point in time: an ISO datetime with an offset (2026-12-11T09:30:00Z,
 * 2026-12-11T10:30:00+01:00) or a plain date (2026-12-11), read as UTC
 * midnight.
 */
const instant = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()])
  .transform((s) => new Date(s));

export const auditEventsQuerySchema = z
  .object({
    actorId: z.uuid().optional(),
    // Exact (decision.approved) or a prefix ending in a dot (decision.).
    action: z
      .string()
      .max(100)
      .regex(/^[a-z_]+(\.[a-z_]+)*\.?$/)
      .optional(),
    targetType: z
      .string()
      .max(50)
      .regex(/^[a-z_]+$/)
      .optional(),
    // Text, not uuid: login.failed targets the email typed.
    targetId: z.string().min(1).max(320).optional(),
    from: instant.optional(), // inclusive
    to: instant.optional(), // exclusive
    cursor: auditCursor.field,
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.targetId !== undefined && q.targetType === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetType'],
        message: 'targetId needs targetType.',
      });
    }
    if (q.from && q.to && q.from > q.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'from must not be after to.',
      });
    }
  });
export type AuditEventsQuery = z.output<typeof auditEventsQuerySchema>;

/**
 * The checked filters, as auditFilterToWhere receives them. All optional and
 * combinable. `action` ending in "." means "starts with"; otherwise exact.
 * `from` is inclusive, `to` exclusive. `targetId` only comes with `targetType`.
 */
export type AuditFilters = Omit<AuditEventsQuery, 'cursor' | 'limit'>;
