import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { RequirePermission } from '../access/access.decorators.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import type { AuthContext } from '../auth/session.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import { decisionSchema, type DecisionInput } from './decision.schemas.js';
import { ApprovalsService } from './approvals.service.js';

// Full paths on the methods: the queue is /approvals and the decision is
// /requests/:id/decision, but both belong to the approver's work.
@Controller()
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get('approvals')
  @RequirePermission('request:decide', 'request:decide_unmanaged')
  queue(@CurrentAuth() auth: AuthContext) {
    return this.approvals.queue(auth.userId);
  }

  @Post('requests/:id/decision')
  @HttpCode(200)
  @RequirePermission('request:decide', 'request:decide_unmanaged')
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodBodyPipe(decisionSchema)) body: DecisionInput,
  ) {
    return this.approvals.decide(auth.userId, id, body);
  }
}
