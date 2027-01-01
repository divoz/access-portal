/**
 * What to tell the approver when POST /requests/:id/decision fails (slice 9,
 * decision 6). Written by the maintainer; decisionErrorMessage.test.ts came
 * first.
 *
 * Rules (ApiError is in ../api; check status and code):
 * - 409 ALREADY_DECIDED -> "Someone else has already decided this request."
 * - 409 STALE_VERSION -> "This request changed while you were looking at it.
 *   The list has been refreshed; check it and try again."
 * - 409 REQUEST_NOT_PENDING -> "The requester cancelled this request."
 * - 404 -> "This request is no longer waiting for your decision."
 * - 403 SELF_APPROVAL -> "You can't decide your own request."
 * - 403 FORBIDDEN -> "You no longer have permission to decide requests."
 *   (permissions are checked on every request, so a role can be removed while
 *   the page is open)
 * - 422 -> the messages from error.details.blockers joined with " ", or the
 *   server's message if there are none. `details` is Record<string, unknown>:
 *   blockers may be missing or malformed.
 * - 400 -> the server's message
 * - anything else (5xx, network, not an ApiError) -> "Something went wrong.
 *   Try again."
 */
export function decisionErrorMessage(_error: unknown): string {
  throw new Error('TODO: maintainer writes this');
}
