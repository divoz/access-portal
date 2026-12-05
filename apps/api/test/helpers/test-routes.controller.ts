import { Controller, Get } from '@nestjs/common';
import { RequirePermission } from '../../src/access/access.decorators.js';

/**
 * Routes that exist only in tests (createTestApp's extraControllers), to
 * exercise PermissionGuard. Never registered in the real app, and left out of
 * the route-label test on purpose: `unlabelled` has no label by design.
 */
@Controller('test-access')
export class TestRoutesController {
  @Get('admin-only')
  @RequirePermission('audit:read')
  adminOnly() {
    return { ok: true };
  }

  @Get('any-of')
  @RequirePermission('request:decide', 'audit:read')
  anyOf() {
    return { ok: true };
  }

  @Get('unlabelled')
  unlabelled() {
    return { ok: true };
  }
}
