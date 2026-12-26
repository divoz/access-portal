import { ApiError } from '../api';
import { errorMessage } from '../components/ErrorState';

/**
 * error.details, read without relying on the field's type: ApiError gains
 * `details` when the maintainer adds it to api.ts (see the TODO there).
 */
function detailsOf(error: ApiError): Record<string, unknown> | undefined {
  const details: unknown = Reflect.get(error, 'details');
  return typeof details === 'object' && details !== null
    ? (details as Record<string, unknown>)
    : undefined;
}

/** What the new-request form says when POST /requests fails (slice 8, decision 6). */
export function submitErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return errorMessage(error);
  if (error.status === 409 && error.code === 'DUPLICATE_PENDING_REQUEST') {
    const number = detailsOf(error)?.number;
    // No details: api.ts doesn't pass them yet, or the other request was
    // cancelled in between.
    return typeof number === 'number'
      ? `You already have a pending request for this (REQ-${number})`
      : 'You already have a pending request for this.';
  }
  // 400, 409 and 422 messages are written for people and never echo input.
  if (error.status === 400 || error.status === 409 || error.status === 422) {
    return error.message;
  }
  return errorMessage(error);
}
