import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermission } from '../access/access.decorators.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import type { AuthContext } from '../auth/session.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import {
  listMineQuerySchema,
  submitRequestSchema,
  type ListMineQuery,
  type SubmitRequestInput,
} from './requests.schemas.js';
import { RequestsService } from './requests.service.js';

@Controller('requests')
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Post()
  @RequirePermission('request:create')
  async submit(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodBodyPipe(submitRequestSchema)) body: SubmitRequestInput,
  ) {
    return { request: await this.requests.submit(auth.userId, body) };
  }

  // Declared before :id, so "mine" isn't taken for an id.
  @Get('mine')
  @RequirePermission('request:read_own')
  mine(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodBodyPipe(listMineQuerySchema, 'query')) query: ListMineQuery,
  ) {
    return this.requests.listMine(auth.userId, query);
  }

  @Get(':id')
  @RequirePermission('request:read_own', 'request:decide', 'request:read_all')
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
  ) {
    return { request: await this.requests.findVisible(auth.userId, id) };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('request:read_own')
  async cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
  ) {
    return { request: await this.requests.cancel(auth.userId, id) };
  }
}
