import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { ApiError } from "../api";
import { ErrorState } from "../components/ErrorState";
import { Loading } from "../components/Loading";
import { useMe } from "./useMe";

export function RequireAuth({ children }: { children: ReactNode }): ReactNode {
  const me = useMe();
  const location = useLocation();

  if (me.error) {
    if (me.error instanceof ApiError && me.error.status === 401) {
      const next = location.pathname + location.search;
      const encodedNext = encodeURIComponent(next);
      const loginPath = `/login?next=${encodedNext}`;
      return <Navigate replace to={loginPath} />;
    } else {
      return <ErrorState error={me.error} />;
    }
  }

  if (!me.data) {
    return <Loading />;
  }
  return children;
}
