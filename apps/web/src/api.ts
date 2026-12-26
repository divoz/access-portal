// Non-2xx → ApiError { status, code, message }; network failure → ApiError(0, 'NETWORK_ERROR').
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  signal?: AbortSignal;
}

/** Calls /api/v1{path}. Resolves to parsed JSON, or undefined for 204. */
export async function api<T>(path: string, options?: ApiOptions): Promise<T> {
  const url = "/api/v1" + path;
  let res: Response;

  const fetchOptions: RequestInit = {
    method: options?.method ?? "GET",
    signal: options?.signal,
  };

  if (options?.body !== undefined) {
    fetchOptions.headers = {
      "Content-Type": "application/json",
    };
    fetchOptions.body = JSON.stringify(options.body);
  }

  try {
    res = await fetch(url, fetchOptions);
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Could not reach the server.");
  }

  // 204 = no content
  if (res.status === 204) {
    return undefined as T;
  }

  // Error response
  if (!res.ok) {
    let body: unknown;

    try {
      body = await res.json();
    } catch {
      body = undefined;
    }

    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null &&
      "code" in body.error &&
      typeof body.error.code === "string" &&
      "message" in body.error &&
      typeof body.error.message === "string"
    ) {
      // TODO (maintainer): details. Add `readonly details?: Record<string, unknown>`
      // to ApiError and pass body.error.details here when it is an object
      // (slice 8: the 409 DUPLICATE_PENDING_REQUEST carries { requestId, number }).
      throw new ApiError(res.status, body.error.code, body.error.message);
    }

    throw new ApiError(res.status, "UNKNOWN", "Something went wrong.");
  }

  // Successful response
  return (await res.json()) as T;
}
