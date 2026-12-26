// STUB: the maintainer writes this function (slice 8, decision 4).
// The tests in displayStatus.test.ts are written first and fail until then.
//
// What a requester sees in the Status column of /requests, from the request
// and its grant (GET /requests/mine), at the time `now`:
//
//   status 'pending'   -> 'pending'
//   status 'rejected'  -> 'rejected'
//   status 'cancelled' -> 'cancelled'
//   status 'approved':
//     grant null                                -> 'approved'  (shouldn't happen:
//                                                  the grant is created in the
//                                                  approval's transaction)
//     grant.revokedAt set, revokeReason 'expired' -> 'expired' (closed by the
//                                                  expiry job, or by a later
//                                                  approval for the same level)
//     grant.revokedAt set, any other reason     -> 'revoked'   (an admin revoked it)
//     grant.revokedAt null, expiresAt <= now    -> 'expired'   (past its expiry,
//                                                  the job hasn't closed it yet;
//                                                  GET /grants/mine hides it too)
//     grant.revokedAt null, expiresAt > now     -> 'active'
//
// Pure: no Date.now() inside, so tests pass `now`.
import type { MyRequest } from '../types';

export type DisplayStatus =
  | 'pending'
  | 'rejected'
  | 'cancelled'
  | 'active'
  | 'expired'
  | 'revoked'
  | 'approved';

export function displayStatus(
  _request: Pick<MyRequest, 'status' | 'grant'>,
  _now: Date,
): DisplayStatus {
  throw new Error('TODO: maintainer writes this');
}
