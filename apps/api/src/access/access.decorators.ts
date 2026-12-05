import { SetMetadata } from '@nestjs/common';
import { isPermission, type Permission } from './permissions.js';

// Access labels (system design, step 7). Every route method carries exactly
// one. A route without one is denied to everyone: 401 without a session, 403
// with one. test/route-labels.e2e-spec.ts fails if any route has none or more
// than one.
//
// The labels are method decorators only, so they can't be put on a whole
// controller: a class-level @Public() would silently expose every method
// added to it later. Guards read them from the route method alone.

export const IS_PUBLIC = 'access:public';
export const IS_AUTHENTICATED = 'access:authenticated';
export const REQUIRED_PERMISSIONS = 'access:permissions';

/** Anyone, signed in or not. */
export const Public = (): MethodDecorator => SetMetadata(IS_PUBLIC, true);

/** Any signed-in user, whatever their permissions. */
export const Authenticated = (): MethodDecorator =>
  SetMetadata(IS_AUTHENTICATED, true);

/**
 * A signed-in user holding ANY ONE of the listed permissions.
 * At least one is required; the check also runs when the app loads, for
 * callers that get past the types.
 */
export function RequirePermission(
  first: Permission,
  ...rest: Permission[]
): MethodDecorator {
  const permissions = [first, ...rest].filter((p) => p !== undefined);
  if (permissions.length === 0) {
    throw new Error('@RequirePermission needs at least one permission.');
  }
  const unknown = permissions.filter((p) => !isPermission(p));
  if (unknown.length > 0) {
    throw new Error(
      `@RequirePermission: unknown permission ${unknown.join(', ')}.`,
    );
  }
  return SetMetadata(
    REQUIRED_PERMISSIONS,
    Object.freeze([...new Set(permissions)]),
  );
}

/** The labels on one route method, as guards and the route test read them. */
export interface AccessLabels {
  public: boolean;
  authenticated: boolean;
  permissions: readonly Permission[] | undefined;
}

export function readAccessLabels(handler: object): AccessLabels {
  return {
    public: Reflect.getMetadata(IS_PUBLIC, handler) === true,
    authenticated: Reflect.getMetadata(IS_AUTHENTICATED, handler) === true,
    permissions: Reflect.getMetadata(REQUIRED_PERMISSIONS, handler) as
      readonly Permission[] | undefined,
  };
}
