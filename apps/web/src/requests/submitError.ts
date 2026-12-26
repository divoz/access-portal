import { ApiError } from '../api';
import { errorMessage } from '../components/ErrorState';

/** What the new-request form says when POST /requests fails (slice 8, decision 6). */
export function submitErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return errorMessage(error);
  if (error.status === 409 && error.code === 'DUPLICATE_PENDING_REQUEST') {
    const number = error.details?.number;
    // No details: the other request was cancelled in between.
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
