import { Logger } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedRequest } from '../auth/session.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PermissionService } from './permission.service.js';

describe('PermissionService.recordDenied', () => {
  const req = {
    method: 'GET',
    baseUrl: '',
    route: { path: '/api/v1/test-access/admin-only' },
    originalUrl: '/api/v1/test-access/admin-only?token=secret',
    auth: { sessionId: 's1', userId: 'u1' },
  } as unknown as AuthenticatedRequest;

  afterEach(() => vi.restoreAllMocks());

  it('records the route pattern, never the requested URL', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    const service = new PermissionService(
      {} as PrismaService,
      { record } as unknown as AuditService,
    );
    await service.recordDenied(req, ['audit:read']);
    expect(record).toHaveBeenCalledWith({
      actorType: 'user',
      actorId: 'u1',
      action: 'permission.denied',
      targetType: 'route',
      targetId: 'GET /api/v1/test-access/admin-only',
      metadata: {
        method: 'GET',
        path: '/api/v1/test-access/admin-only',
        required: ['audit:read'],
      },
    });
    expect(JSON.stringify(record.mock.calls)).not.toContain('secret');
  });

  it('never throws when the audit write fails, and logs the error', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const service = new PermissionService(
      {} as PrismaService,
      {
        record: () => Promise.reject(new Error('audit store down')),
      } as unknown as AuditService,
    );

    await expect(
      service.recordDenied(req, ['audit:read']),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(
        /Could not record permission\.denied .*audit store down/,
      ),
    );
  });
});
