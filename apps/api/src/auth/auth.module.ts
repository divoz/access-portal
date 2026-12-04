import { DynamicModule, Module } from '@nestjs/common';
import type { Env } from '../config/env.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { DemoAuthController } from './demo-auth.controller.js';
import { LoginThrottleService } from './login-throttle.service.js';
import { PasswordService } from './password.service.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';

@Module({})
export class AuthModule {
  static register(env: Env): DynamicModule {
    return {
      module: AuthModule,
      controllers: [
        AuthController,
        ...(env.DEMO_MODE ? [DemoAuthController] : []),
      ],
      providers: [
        AuthService,
        PasswordService,
        SessionService,
        LoginThrottleService,
        SessionGuard,
      ],
      exports: [SessionGuard, SessionService],
    };
  }
}
