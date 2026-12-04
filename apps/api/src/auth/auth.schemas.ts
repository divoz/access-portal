import { z } from 'zod';

export const loginSchema = z
  .object({
    // Trimmed and lowercased before anything else sees it, including lockout
    // counting. 254 is the longest valid email address.
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    // Not trimmed: spaces are part of a password. The cap keeps Argon2 work bounded.
    password: z.string().min(1).max(200),
  })
  .strict();
export type LoginInput = z.output<typeof loginSchema>;

export const DEMO_PERSONAS = {
  priya: 'priya@acme.test',
  tom: 'tom@acme.test',
  sam: 'sam@acme.test',
} as const;
export type DemoPersona = keyof typeof DEMO_PERSONAS;

export const demoLoginSchema = z
  .object({ persona: z.enum(['priya', 'tom', 'sam']) })
  .strict();
export type DemoLoginInput = z.output<typeof demoLoginSchema>;
