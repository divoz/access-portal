import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../access/access.decorators.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import { clientIp, startSession } from './auth.controller.js';
import { demoLoginSchema, type DemoLoginInput } from './auth.schemas.js';
import { AuthService } from './auth.service.js';

/**
 * One-click sign-in as a sample person (docs/screens/login-with-demo-accounts.png).
 * AuthModule registers this controller only when DEMO_MODE=true; otherwise the
 * route doesn't exist and returns the ordinary 404.
 */
@Controller('auth')
export class DemoAuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('demo-login')
  @HttpCode(200)
  async demoLogin(
    @Body(new ZodBodyPipe(demoLoginSchema)) body: DemoLoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return startSession(
      res,
      await this.auth.demoLogin(body.persona, clientIp(req)),
    );
  }
}
