import { z } from 'zod';

/**
 * Body of POST /grants/:id/revoke. "expired" is refused: as a revoke_reason it
 * marks a grant ended by expiry (step 5), so an admin can't write it by hand.
 */
export const revokeGrantSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .refine((r) => r.toLowerCase() !== 'expired', {
        message: '"expired" is reserved for grants ended by expiry.',
      }),
  })
  .strict();
export type RevokeGrantInput = z.output<typeof revokeGrantSchema>;
