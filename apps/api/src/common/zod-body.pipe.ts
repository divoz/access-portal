import { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiError } from './api-error.js';

/**
 * Validates a request body (or, with `what = 'query'`, a query string) with a
 * Zod schema. On failure the message names the fields only, never their
 * values, so a password can't leak into a response.
 */
export class ZodBodyPipe<S extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<S>
> {
  constructor(
    private readonly schema: S,
    private readonly what = 'request body',
  ) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;

    const fields = new Set<string>();
    for (const issue of result.error.issues) {
      if (issue.code === 'unrecognized_keys')
        issue.keys.forEach((k) => fields.add(k));
      else fields.add(issue.path.join('.') || '(body)');
    }
    throw new ApiError(
      400,
      'VALIDATION_FAILED',
      `Invalid ${this.what}: ${[...fields].join(', ')}.`,
    );
  }
}
