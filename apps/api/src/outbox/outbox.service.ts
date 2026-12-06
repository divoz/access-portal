import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Writes outbox rows (system design, steps 3 and 5). Always inside the
 * transaction of the change the message announces, so both happen or neither.
 * A publisher (milestone 4) sends unpublished rows to the queue.
 */
@Injectable()
export class OutboxService {
  /** Keep payloads to ids: consumers load the rest, and free text stays out of the queue. */
  async enqueue(
    tx: Prisma.TransactionClient,
    type: string,
    payload: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.outbox.create({ data: { type, payload } });
  }
}
