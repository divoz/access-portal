import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { RequirePermission } from '../access/access.decorators.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import type { AuthContext } from '../auth/session.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import { revokeGrantSchema, type RevokeGrantInput } from './grants.schemas.js';
import { GrantsService } from './grants.service.js';

@Controller('grants')
export class GrantsController {
  constructor(private readonly grants: GrantsService) {}

  @Get('mine')
  @RequirePermission('grant:read_own')
  mine(@CurrentAuth() auth: AuthContext) {
    return this.grants.listMine(auth.userId);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @RequirePermission('grant:revoke')
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodBodyPipe(revokeGrantSchema)) body: RevokeGrantInput,
  ) {
    return this.grants.revoke(auth.userId, id, body);
  }
}
