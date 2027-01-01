import { ApiError } from '../api';

const GENERIC = 'Something went wrong. Try again.';

export function decisionErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return GENERIC;
  }

  if (error.status === 409 && error.code === 'ALREADY_DECIDED') {
    return 'Someone else has already decided this request.';
  }
  if (error.status === 409 && error.code === 'STALE_VERSION') {
    return 'This request changed while you were looking at it. The list has been refreshed; check it and try again.';
  }
  if (error.status === 409 && error.code === 'REQUEST_NOT_PENDING') {
    return 'The requester cancelled this request.';
  }

  if (error.status === 404) {
    return 'This request is no longer waiting for your decision.';
  }

  if (error.status === 403 && error.code === 'SELF_APPROVAL') {
    return "You can't decide your own request.";
  }
  if (error.status === 403 && error.code === 'FORBIDDEN') {
    return 'You no longer have permission to decide requests.';
  }

  if (error.status === 422) {
    const blockers = error.details?.blockers;

    if (Array.isArray(blockers)) {
      const messages: string[] = [];

      for (const b of blockers) {
        if (
          typeof b === 'object' &&
          b !== null &&
          typeof b.message === 'string'
        ) {
          messages.push(b.message);
        }
      }

      if (messages.length > 0) {
        return messages.join(' ');
      }
    }

    return error.message; // no usable blockers → the server's message
  }

  if (error.status === 400) {
    return error.message;
  }

  return GENERIC;
}
