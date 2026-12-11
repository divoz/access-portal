import { z } from 'zod';

/**
 * Opaque pagination cursors (system design, step 6, "Pagination"): the last
 * row's sort keys as JSON, sent to the client as base64url. `wire` checks the
 * decoded JSON (and may transform it, e.g. ISO string to Date); anything that
 * isn't valid base64url JSON matching it is a garbled cursor, a 400.
 *
 * Used by GET /requests/mine and GET /admin/audit-events.
 */
export function cursorCodec<W extends z.ZodType>(wire: W) {
  const decode = (
    raw: string,
  ): { ok: true; value: z.output<W> } | { ok: false } => {
    try {
      const parsed = wire.safeParse(
        JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')),
      );
      return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
    } catch {
      return { ok: false };
    }
  };

  return {
    /** Turns the wire form (the JSON before any transform) into the cursor string. */
    encode: (value: z.input<W>): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url'),

    /** The `cursor` query field: optional, decoded, 400 when garbled. */
    field: z
      .string()
      .max(200)
      .transform((raw, ctx) => {
        const result = decode(raw);
        if (!result.ok) {
          ctx.addIssue({ code: 'custom', message: 'Invalid cursor.' });
          return z.NEVER;
        }
        return result.value;
      })
      .optional(),
  };
}
