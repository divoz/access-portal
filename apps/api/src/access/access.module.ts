import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SessionGuard } from '../auth/session.guard.js';
import { PermissionGuard } from './permission.guard.js';
import { PermissionService } from './permission.service.js';

/**
 * Deny-by-default access control for every route (system design, step 7).
 * Both global guards are registered here, in this order, because Nest runs
 * global guards in registration order: SessionGuard first (who are you? 401),
 * then PermissionGuard (may you? 403). Don't register APP_GUARDs elsewhere.
 */
@Global()
@Module({
  providers: [
    PermissionService,
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
  exports: [PermissionService],
})
export class AccessModule {}
