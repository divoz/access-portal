import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

export const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_EMAIL_AND_IP = 5;
export const MAX_FAILURES_PER_IP = 50;

/**
 * Login lockout, counted in login_attempts by the email as typed, whether or
 * not an account exists.
 *
 * - email + IP: 5 failures in 15 minutes. A successful login from that IP
 *   resets the count, so a typo after signing in doesn't lock anyone out.
 * - IP alone: 50 failures in 15 minutes, across all emails.
 *
 * Blocked attempts are not recorded here, so hammering a locked account
 * doesn't keep extending the lockout. The window ends 15 minutes after the
 * failures that caused it.
 *
 * Known gaps: count-then-insert isn't atomic, so parallel requests can slip a
 * few attempts past the limit; and one email attacked from many IPs is only
 * limited per IP (system design, step 7).
 */
@Injectable()
export class LoginThrottleService {
  constructor(private readonly prisma: PrismaService) {}

  async isBlocked(email: string, ip: string): Promise<boolean> {
    const windowStart = new Date(Date.now() - LOCKOUT_WINDOW_MS);

    const lastSuccess = await this.prisma.loginAttempt.findFirst({
      where: { email, ip, succeeded: true, attemptedAt: { gt: windowStart } },
      orderBy: { attemptedAt: 'desc' },
      select: { attemptedAt: true },
    });
    const emailIpSince = lastSuccess?.attemptedAt ?? windowStart;

    const [emailIpFailures, ipFailures] = await Promise.all([
      this.prisma.loginAttempt.count({
        where: {
          email,
          ip,
          succeeded: false,
          attemptedAt: { gt: emailIpSince },
        },
      }),
      this.prisma.loginAttempt.count({
        where: { ip, succeeded: false, attemptedAt: { gt: windowStart } },
      }),
    ]);
    return (
      emailIpFailures >= MAX_FAILURES_PER_EMAIL_AND_IP ||
      ipFailures >= MAX_FAILURES_PER_IP
    );
  }

  async record(
    email: string,
    ip: string,
    succeeded: boolean,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    // attemptedAt is set by the app, not the database default, so it uses the
    // same clock as isBlocked's window.
    await tx.loginAttempt.create({
      data: { email, ip, succeeded, attemptedAt: new Date() },
    });
  }
}
