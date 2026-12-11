import { z } from 'zod';

// Only the exact string "true" turns a flag on. Anything else (unset, empty,
// "TRUE", "1") is off, so a typo can never switch demo mode on by accident.
const flag = z
  .string()
  .optional()
  .transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  DEMO_MODE: flag,
  ALLOW_DEMO_IN_PRODUCTION: flag,
  // Number of reverse proxies in front of the app (Express "trust proxy" hop
  // count). 0 = trust none and use the socket address. Never `true`: that would
  // trust whatever X-Forwarded-For the client sends and let it dodge IP limits.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  // The expiry and clean-up job (src/expiry). On unless exactly "false": it
  // ends access when grants expire, so a typo must not switch it off. Tests
  // turn it off and call ExpiryJob.runOnce themselves.
  EXPIRY_JOB_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
});

export type Env = z.infer<typeof envSchema>;

/** Reads and checks the environment. Throws if the app must not start. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment variables: ${fields}`);
  }
  const env = parsed.data;
  if (
    env.DEMO_MODE &&
    env.NODE_ENV === 'production' &&
    !env.ALLOW_DEMO_IN_PRODUCTION
  ) {
    throw new Error(
      'Refusing to start: DEMO_MODE=true with NODE_ENV=production. ' +
        'Set ALLOW_DEMO_IN_PRODUCTION=true if this is really intended.',
    );
  }
  return env;
}

/** Injection token for the checked environment. */
export const ENV = Symbol('ENV');
