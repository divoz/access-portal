import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';

/**
 * Marks a route as reachable without signing in. Only a label for now: the
 * deny-by-default RBAC guard that reads it arrives in slice 3 (system design, step 7).
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);
