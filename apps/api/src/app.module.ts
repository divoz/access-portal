import { DynamicModule, Module } from '@nestjs/common';
import { AccessModule } from './access/access.module.js';
import { ApprovalsModule } from './approvals/approvals.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ENV, type Env } from './config/env.js';
import { ExpiryModule } from './expiry/expiry.module.js';
import { GrantsModule } from './grants/grants.module.js';
import { HealthController } from './health.controller.js';
import { OutboxModule } from './outbox/outbox.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RequestsModule } from './requests/requests.module.js';

@Module({})
export class AppModule {
  /** Built from the checked environment, so tests can start the app with their own settings. */
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        PrismaModule,
        AuditModule,
        OutboxModule,
        AccessModule,
        AuthModule.register(env),
        CatalogModule,
        RequestsModule,
        ApprovalsModule,
        GrantsModule,
        ExpiryModule,
      ],
      controllers: [HealthController],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
