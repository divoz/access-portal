import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../common/public.decorator.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import { loginSchema, type LoginInput } from './auth.schemas.js';
import { AuthService, type LoginResult } from './auth.service.js';
import { CurrentAuth } from './current-auth.decorator.js';
import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  SESSION_TTL_MS,
  type AuthContext,
} from './session.js';
import { SessionGuard } from './session.guard.js';

/** Client IP after the configured number of trusted proxies (TRUST_PROXY). */
export const clientIp = (req: Request) =>
  req.ip ?? req.socket.remoteAddress ?? 'unknown';

/** Sets the session cookie and returns the public part of a login result. */
export function startSession(res: Response, { session, user }: LoginResult) {
  res.cookie(SESSION_COOKIE, session.token, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: SESSION_TTL_MS,
  });
  return { user };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodBodyPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return startSession(res, await this.auth.login(body, clientIp(req)));
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(auth.sessionId, auth.userId);
    res.clearCookie(SESSION_COOKIE, SESSION_COOKIE_OPTIONS);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.me(auth.userId);
  }
}
