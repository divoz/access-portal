// STUB. The maintainer writes this file by hand (CLAUDE.md, slice 7 decision 8).
// Contract (system design, step 6; tests in api.test.ts):
// - one fetch wrapper; `path` is relative to /api/v1 and the URL stays relative
//   (one origin, no CORS)
// - sends and parses JSON; a 204 has no body and resolves to undefined
// - a non-2xx response throws ApiError { status, code, message } read from
//   { error: { code, message } }
// - a non-JSON error body throws ApiError(status, 'UNKNOWN', …); a network
//   failure throws ApiError(0, 'NETWORK_ERROR', …)

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    throw new Error('TODO: maintainer writes this');
  }
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
  signal?: AbortSignal;
}

/** Calls /api/v1{path}. Resolves to the parsed JSON body, or undefined for 204. */
export async function api<T>(_path: string, _options?: ApiOptions): Promise<T> {
  throw new Error('TODO: maintainer writes this');
}
