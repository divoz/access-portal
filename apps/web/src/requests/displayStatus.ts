import type { MyRequest } from "../types";

export type DisplayStatus =
  | "pending"
  | "rejected"
  | "cancelled"
  | "active"
  | "expired"
  | "revoked"
  | "approved";

export function displayStatus(
  request: Pick<MyRequest, "status" | "grant">,
  now: Date,
): DisplayStatus {
  if (request.status === "pending") {
    return "pending";
  }

  if (request.status === "rejected") {
    return "rejected";
  }

  if (request.status === "cancelled") {
    return "cancelled";
  }

  if (request.status === "approved") {
    const grant = request.grant;

    if (grant === null) {
      return "approved";
    }

    if (grant.revokedAt !== null) {
      if (grant.revokeReason === "expired") {
        return "expired";
      }

      return "revoked";
    }

    if (new Date(grant.expiresAt) <= now) {
      return "expired";
    }

    return "active";
  }

  return "approved";
}
