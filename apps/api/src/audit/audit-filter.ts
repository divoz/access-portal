import type { Prisma } from '@prisma/client';
import type { AuditFilters } from './audit.schemas.js';

/**
 * Turns the audit log query filters into a Prisma where. Fields are
 * combined with AND; a missing filter adds nothing; no filters = everything
 * (the route already requires audit:read, so this narrows, it doesn't protect).
 * Written by hand.
 *
 * An action ending in "." is a prefix. Prisma's startsWith becomes SQL LIKE,
 * where "_" and "%" are wildcards, so they're escaped first: otherwise
 * "audit_test." would also match "auditxtest.".
 */

export function auditFilterToWhere(
  filters: AuditFilters,
): Prisma.AuditEventWhereInput {
  const where: Prisma.AuditEventWhereInput = {};

  if (filters.actorId) {
    where.actorId = filters.actorId;
  }

  if (filters.action) {
    if (filters.action.endsWith('.')) {
      const prefix = filters.action.replace(/[\\%_]/g, '\\$&');
      where.action = { startsWith: prefix };
    } else {
      where.action = filters.action;
    }
  }

  if (filters.targetType) {
    where.targetType = filters.targetType;
  }

  if (filters.targetId) {
    where.targetId = filters.targetId;
  }

  if (filters.from || filters.to) {
    where.occurredAt = {
      ...(filters.from && { gte: filters.from }),
      ...(filters.to && { lt: filters.to }),
    };
  }

  return where;
}
