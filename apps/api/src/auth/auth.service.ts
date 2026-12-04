import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DEMO_PERSONAS,
  type DemoPersona,
  type LoginInput,
} from './auth.schemas.js';
import { LoginThrottleService } from './login-throttle.service.js';
import { PasswordService } from './password.service.js';
import { SessionService, type NewSession } from './session.service.js';

export interface LoginResult {
  session: NewSession;
  user: { id: string; name: string; email: string };
}

// One response for unknown email, wrong password, disabled account and
// account without a password, so none of them can be told apart.
const invalidCredentials = () =>
  new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
// One response whether or not the account exists.
const tooManyAttempts = () =>
  new ApiError(
    429,
    'TOO_MANY_ATTEMPTS',
    'Too many failed sign-in attempts. Try again in 15 minutes.',
  );

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly throttle: LoginThrottleService,
  ) {}

  async login(
    { email, password }: LoginInput,
    ip: string,
  ): Promise<LoginResult> {
    if (await this.throttle.isBlocked(email, ip)) {
      await this.audit.record({
        actorType: 'anonymous',
        action: 'login.failed',
        targetType: 'email',
        targetId: email,
        metadata: { reason: 'rate_limited', ip },
      });
      throw tooManyAttempts();
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        passwordHash: true,
      },
    });
    // Always verify (against a dummy hash if needed) before looking at status,
    // so every failure takes the same time.
    const passwordOk = await this.passwords.verify(
      user?.passwordHash ?? null,
      password,
    );

    if (!user || !passwordOk || user.status !== 'active') {
      await this.throttle.record(email, ip, false);
      await this.audit.record({
        actorType: 'anonymous',
        action: 'login.failed',
        targetType: 'email',
        targetId: email,
        metadata: { reason: 'invalid_credentials', ip },
      });
      throw invalidCredentials();
    }

    const session = await this.prisma.$transaction(async (tx) => {
      await this.throttle.record(email, ip, true, tx);
      const s = await this.sessions.create(user.id, tx);
      await this.audit.record(
        {
          actorType: 'user',
          actorId: user.id,
          action: 'login.succeeded',
          targetType: 'user',
          targetId: user.id,
          metadata: { method: 'password', sessionId: s.id, ip },
        },
        tx,
      );
      return s;
    });
    return {
      session,
      user: { id: user.id, name: user.name, email: user.email },
    };
  }

  /** Only reachable when DEMO_MODE=true (the controller isn't registered otherwise). */
  async demoLogin(persona: DemoPersona, ip: string): Promise<LoginResult> {
    const user = await this.prisma.user.findFirst({
      where: { email: DEMO_PERSONAS[persona], status: 'active' },
      select: { id: true, name: true, email: true },
    });
    if (!user)
      throw new ApiError(
        404,
        'NOT_FOUND',
        'Demo account not found. Run the seed.',
      );

    const session = await this.prisma.$transaction(async (tx) => {
      const s = await this.sessions.create(user.id, tx);
      await this.audit.record(
        {
          actorType: 'user',
          actorId: user.id,
          action: 'login.succeeded',
          targetType: 'user',
          targetId: user.id,
          metadata: { method: 'demo', persona, sessionId: s.id, ip },
        },
        tx,
      );
      return s;
    });
    return { session, user };
  }

  async logout(sessionId: string, userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.sessions.revoke(sessionId, userId, tx);
      if (!revoked) return;
      await this.audit.record(
        {
          actorType: 'user',
          actorId: userId,
          action: 'session.revoked',
          targetType: 'session',
          targetId: sessionId,
          metadata: { reason: 'logout' },
        },
        tx,
      );
    });
  }

  /** Profile, roles and permissions. Scoped in the query to the caller's own active account. */
  async me(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: 'active' },
      select: {
        id: true,
        name: true,
        email: true,
        roles: {
          select: {
            role: {
              select: {
                key: true,
                permissions: {
                  select: { permission: { select: { key: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!user)
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');

    const roles = user.roles.map((r) => r.role.key).sort();
    const permissions = [
      ...new Set(
        user.roles.flatMap((r) =>
          r.role.permissions.map((p) => p.permission.key),
        ),
      ),
    ].sort();
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      roles,
      permissions,
    };
  }
}
