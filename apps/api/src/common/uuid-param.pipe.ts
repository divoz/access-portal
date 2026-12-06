import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from './api-error.js';

const uuid = z.uuid();

/**
 * A route id that isn't a UUID can't match any row, so it gets the same 404 as
 * a missing one. Without this, Prisma throws on the uuid column (a 500).
 */
export class UuidParamPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    const result = uuid.safeParse(value);
    if (!result.success) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    return result.data;
  }
}
