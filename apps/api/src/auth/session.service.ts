import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashSessionToken, SESSION_TTL_MS } from './session.js';

export interface NewSession {
  id: string;
  /** The raw token. Goes into the cookie only; never stored, logged or audited. */
  token: string;
  expiresAt: Date;
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  /** Always a new session: an old token is never reused after login. */
  async create(
    userId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<NewSession> {
    const token = randomBytes(32).toString('base64url'); // 256 bits
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const { id } = await tx.session.create({
      data: { userId, tokenHash: hashSessionToken(token), expiresAt },
      select: { id: true },
    });
    return { id, token, expiresAt };
  }

  /** Revokes the caller's own session. Returns false if it was already revoked. */
  async revoke(
    sessionId: string,
    userId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<boolean> {
    const { count } = await tx.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  }
}
