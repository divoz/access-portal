import { z } from 'zod';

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

export function encodeCursor({ createdAt, number }: ListCursor): string {
  return Buffer.from(
    JSON.stringify({ c: createdAt.toISOString(), n: number }),
  ).toString('base64url');
}

const cursorJson = z
  .object({ c: z.iso.datetime(), n: z.int().min(1) })
  .strict();

function decodeCursor(raw: string): ListCursor | null {
  try {
    const parsed = cursorJson.safeParse(
      JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')),
    );
    return parsed.success
      ? { createdAt: new Date(parsed.data.c), number: parsed.data.n }
      : null;
  } catch {
    return null;
  }
}

export const listMineQuerySchema = z
  .object({
    cursor: z
      .string()
      .max(200)
      .transform((raw, ctx) => {
        const cursor = decodeCursor(raw);
        if (!cursor) {
          ctx.addIssue({ code: 'custom', message: 'Invalid cursor.' });
          return z.NEVER;
        }
        return cursor;
      })
      .optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type ListMineQuery = z.output<typeof listMineQuerySchema>;
