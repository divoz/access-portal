import { Injectable, OnModuleInit } from '@nestjs/common';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { hashPassword } from './argon2.js';

@Injectable()
export class PasswordService implements OnModuleInit {
  /** Hash of a random password nobody knows, made with the real settings. */
  private dummyHash: string;

  async onModuleInit() {
    this.dummyHash = await hashPassword(randomBytes(32).toString('base64url'));
  }

  /**
   * Checks a password. When there is no stored hash (unknown email, or a user
   * without a password) it still runs a full Argon2 verify against the dummy
   * hash, so the response takes as long as a real check and timing doesn't
   * reveal which emails have accounts.
   */
  async verify(storedHash: string | null, password: string): Promise<boolean> {
    if (storedHash === null) {
      await argon2.verify(this.dummyHash, password).catch(() => false);
      return false;
    }
    try {
      return await argon2.verify(storedHash, password);
    } catch {
      return false; // malformed stored hash: treat as a wrong password
    }
  }
}
