import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermission } from '../access/access.decorators.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import {
  auditEventsQuerySchema,
  type AuditEventsQuery,
} from './audit.schemas.js';
import { AuditQueryService } from './audit-query.service.js';

@Controller('admin/audit-events')
export class AuditController {
  constructor(private readonly auditLog: AuditQueryService) {}

  /** The audit log, newest first, filtered and paginated (step 6). */
  @Get()
  @RequirePermission('audit:read')
  list(
    @Query(new ZodBodyPipe(auditEventsQuerySchema, 'query'))
    query: AuditEventsQuery,
  ) {
    return this.auditLog.list(query);
  }
}
