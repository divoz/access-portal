import { z } from 'zod';

/**
 * Body of POST /requests/:id/decision. A comment is required to reject
 * (trimmed, so spaces don't count) and optional to approve; an empty one
 * becomes null.
 */
export const decisionSchema = z
  .object({
    outcome: z.enum(['approved', 'rejected']),
    comment: z.string().trim().max(1000).optional(),
    rowVersion: z.int().min(1),
  })
  .strict()
  .refine((d) => d.outcome !== 'rejected' || !!d.comment, {
    path: ['comment'],
    message: 'A comment is required to reject.',
  })
  .transform((d) => ({ ...d, comment: d.comment || null }));
export type DecisionInput = z.output<typeof decisionSchema>;
