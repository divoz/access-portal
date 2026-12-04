// Password hashing settings, shared by the app and the seed script.
// Kept free of NestJS imports so prisma/seed.ts can use it directly.
import argon2 from 'argon2';

/** Argon2id with the OWASP minimum: 19 MiB memory, 2 passes, 1 lane. */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}
