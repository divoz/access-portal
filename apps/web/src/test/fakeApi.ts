// Test double for src/api.ts, used by tests of code that CALLS the API, so
// they don't depend on the wrapper's internals. The real contract is tested in
// src/api.test.ts against a mocked fetch. Use with:
//   vi.mock('../api', () => import('../test/fakeApi'));
import { vi } from 'vitest';
import type { ApiOptions } from '../api';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const api = vi.fn<(path: string, options?: ApiOptions) => Promise<unknown>>();
