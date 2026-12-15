import { useRouteError } from 'react-router';
import { ErrorState } from '../components/ErrorState';

/** Shown when rendering a route throws. Never shows the error's text. */
export function RouteError() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.warn(error);
  return <ErrorState error={error} />;
}
