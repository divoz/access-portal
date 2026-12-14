import { ApiError } from '../api';

export const GENERIC_ERROR = 'Something went wrong';

/**
 * What to tell the user about a failed call (slice 7, decision 4). 401 never
 * gets here in practice: RequireAuth sends the user to /login.
 */
export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERIC_ERROR;
  if (error.status === 403) return "You don't have access to this";
  if (error.status === 404) return 'Not found';
  // 409 and 422 carry a message written for people (it never echoes input).
  if (error.status === 409 || error.status === 422) return error.message;
  return GENERIC_ERROR;
}

export function ErrorState({ error }: { error: unknown }) {
  return (
    <div role="alert" className="p-8">
      <p className="text-lg font-semibold">{errorMessage(error)}</p>
    </div>
  );
}
