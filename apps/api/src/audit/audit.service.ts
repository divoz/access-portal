import { Injectable } from '@nestjs/common';
import type { ActorType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEntry {
  actorType: ActorType;
  actorId?: string | null;
  /** resource.past_tense_verb, e.g. login.failed */
  action: string;
  targetType?: string;
  targetId?: string;
  /** Never put a password, a session token or its hash in here. */
  metadata?: Prisma.InputJsonObject;
}

/** Writes append-only audit events (system design, step 5). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass `tx` to write the event in the same transaction as the change it records. */
  async record(
    entry: AuditEntry,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await tx.auditEvent.create({
      data: {
        actorType: entry.actorType,
        actorId: entry.actorId ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: entry.metadata ?? {},
      },
    });
  }
}
