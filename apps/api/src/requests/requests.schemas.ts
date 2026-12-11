import { z } from 'zod';
import { cursorCodec } from '../common/cursor.js';

export const submitRequestSchema = z
  .object({
    accessLevelId: z.uuid(),
    durationDays: z.int().min(1),
    // Trimmed first, so padding can't make a short justification long enough.
    justification: z.string().trim().min(20).max(1000),
  })
  .strict();
export type SubmitRequestInput = z.output<typeof submitRequestSchema>;

/**
 * Position after the last row of a page of GET /requests/mine. Sent to the
 * client as opaque base64url; it holds the caller's own row's sort keys,
 * never another row's id.
 */
export interface ListCursor {
  createdAt: Date;
  number: number;
}

const listCursor = cursorCodec(
  z
    .object({ c: z.iso.datetime(), n: z.int().min(1) })
    .strict()
    .transform(({ c, n }): ListCursor => ({
      createdAt: new Date(c),
      number: n,
    })),
);

export const encodeCursor = ({ createdAt, number }: ListCursor): string =>
  listCursor.encode({ c: createdAt.toISOString(), n: number });

export const listMineQuerySchema = z
  .object({
    cursor: listCursor.field,
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type ListMineQuery = z.output<typeof listMineQuerySchema>;
