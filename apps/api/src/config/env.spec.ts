import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('refuses demo mode in production', () => {
    expect(() =>
      loadEnv({ NODE_ENV: 'production', DEMO_MODE: 'true' }),
    ).toThrow(/Refusing to start/);
  });

  it('allows demo mode in production only with the explicit override', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      DEMO_MODE: 'true',
      ALLOW_DEMO_IN_PRODUCTION: 'true',
    });
    expect(env.DEMO_MODE).toBe(true);
  });

  it('allows demo mode outside production', () => {
    expect(
      loadEnv({ NODE_ENV: 'development', DEMO_MODE: 'true' }).DEMO_MODE,
    ).toBe(true);
  });

  it('turns flags on only for the exact string "true"', () => {
    for (const value of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
      expect(loadEnv({ DEMO_MODE: value }).DEMO_MODE).toBe(false);
    }
  });

  it('keeps the expiry job on unless EXPIRY_JOB_ENABLED is exactly "false"', () => {
    expect(loadEnv({ EXPIRY_JOB_ENABLED: 'false' }).EXPIRY_JOB_ENABLED).toBe(
      false,
    );
    for (const value of [undefined, '', 'true', 'FALSE', '0', 'no']) {
      expect(loadEnv({ EXPIRY_JOB_ENABLED: value }).EXPIRY_JOB_ENABLED).toBe(
        true,
      );
    }
  });

  it('reads TRUST_PROXY as a hop count, default 0', () => {
    expect(loadEnv({}).TRUST_PROXY).toBe(0);
    expect(loadEnv({ TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
  });

  it('rejects TRUST_PROXY=true, which would trust any X-Forwarded-For', () => {
    expect(() => loadEnv({ TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
    expect(() => loadEnv({ TRUST_PROXY: '-1' })).toThrow(/TRUST_PROXY/);
  });
});
