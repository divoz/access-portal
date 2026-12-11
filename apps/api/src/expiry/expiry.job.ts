import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { ENV, type Env } from '../config/env.js';
import { closeExpiredGrants } from '../grants/expire-grants.js';
import { PrismaService } from '../prisma/prisma.service.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** How often the job runs. */
export const EXPIRY_JOB_INTERVAL_MS = 5 * MINUTE;
/** Grants closed per run at most; the rest wait for the next run. */
export const EXPIRY_BATCH_SIZE = 500;
/** login_attempts older than this are deleted. Lockout only looks back 15 minutes. */
export const LOGIN_ATTEMPT_RETENTION_MS = 7 * DAY;
/** Sessions that expired or were revoked longer ago than this are deleted. */
export const SESSION_RETENTION_MS = 30 * DAY;

export interface ExpiryRunOptions {
  now?: Date;
  /**
   * Narrows which grants are closed. Production never passes it. Tests do,
   * so a run doesn't close other spec files' deliberately expired grants.
   */
  grantWhere?: Prisma.AccessGrantWhereInput;
}

export interface ExpiryRunResult {
  expiredGrants: number;
  deletedLoginAttempts: number;
  deletedSessions: number;
}

/**
 * Ends expired access and clears old working data (system design, steps 4,
 * 5 and 13). Runs every 5 minutes unless EXPIRY_JOB_ENABLED=false.
 *
 * Safe to run in several copies at once (several API instances): each grant
 * is closed in its own transaction by closeExpiredGrants, whose conditional
 * update (WHERE id AND revoked_at IS NULL) lets only one copy through; the
 * other updates 0 rows and writes no audit event. One transaction per grant
 * also means two copies can't deadlock by locking grants in different orders,
 * and one bad grant doesn't hold back the rest.
 *
 * Never deletes audit events.
 */
@Injectable()
export class ExpiryJob implements OnModuleInit {
  private readonly logger = new Logger(ExpiryJob.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerRegistry,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    if (!this.env.EXPIRY_JOB_ENABLED) return;
    // Registered here rather than with @Interval, so the flag can switch it
    // off. ScheduleModule clears it when the app shuts down.
    this.scheduler.addInterval(
      'expiry-job',
      setInterval(() => void this.tick(), EXPIRY_JOB_INTERVAL_MS),
    );
  }

  /** One scheduled run; skipped if this instance's previous run is still going. */
  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.runOnce();
    } catch (error) {
      this.logger.error(`Expiry job failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Closes expired grants, then cleans up. Running it twice changes nothing more. */
  async runOnce({
    now = new Date(),
    grantWhere = {},
  }: ExpiryRunOptions = {}): Promise<ExpiryRunResult> {
    const due = await this.prisma.accessGrant.findMany({
      where: {
        AND: [grantWhere, { revokedAt: null, expiresAt: { lte: now } }],
      },
      orderBy: { expiresAt: 'asc' },
      take: EXPIRY_BATCH_SIZE,
      select: { id: true },
    });

    let expiredGrants = 0;
    for (const { id } of due) {
      try {
        expiredGrants += await this.prisma.$transaction((tx) =>
          closeExpiredGrants(tx, this.audit, now, { id }),
        );
      } catch (error) {
        this.logger.error(
          `Could not close expired grant ${id}: ${(error as Error).message}`,
        );
      }
    }

    const { deletedLoginAttempts, deletedSessions } = await this.cleanUp(now);
    if (expiredGrants + deletedLoginAttempts + deletedSessions > 0) {
      this.logger.log(
        `Expired ${expiredGrants} grants; deleted ${deletedLoginAttempts} login attempts and ${deletedSessions} sessions`,
      );
    }
    return { expiredGrants, deletedLoginAttempts, deletedSessions };
  }

  /** Deletes old login attempts and old ended sessions. */
  private async cleanUp(now: Date) {
    const attemptsBefore = new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS);
    const sessionsBefore = new Date(now.getTime() - SESSION_RETENTION_MS);
    const [attempts, sessions] = await Promise.all([
      this.prisma.loginAttempt.deleteMany({
        where: { attemptedAt: { lt: attemptsBefore } },
      }),
      this.prisma.session.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: sessionsBefore } },
            { revokedAt: { lt: sessionsBefore } },
          ],
        },
      }),
    ]);
    return {
      deletedLoginAttempts: attempts.count,
      deletedSessions: sessions.count,
    };
  }
}
