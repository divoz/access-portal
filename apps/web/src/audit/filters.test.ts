import { describe, expect, it } from 'vitest';
import { readFilters, writeFilters, type AuditFilters } from './filters';

const read = (query: string) => readFilters(new URLSearchParams(query));

describe('audit filters in the URL', () => {
  it('defaults to the last 7 days and nothing else', () => {
    expect(read('')).toEqual({ range: '7d' });
  });

  it.each(['range=1y', 'range=', 'range=toString'])(
    'reads %s as the default range',
    (query) => {
      expect(read(query).range).toBe('7d');
    },
  );

  it('treats empty values as not set', () => {
    expect(read('actorId=&action=&targetId=')).toEqual({ range: '7d' });
  });

  it('leaves the default range and unset filters out of the URL', () => {
    expect(writeFilters({ range: '7d' }).toString()).toBe('');
    expect(writeFilters({ range: 'all' }).toString()).toBe('range=all');
  });

  it('reads back exactly what it wrote', () => {
    const filters: AuditFilters = {
      actorId: 'a1',
      actorName: 'Tom & Co = 100%',
      action: 'login.',
      targetType: 'email',
      targetId: 'priya+test@acme.test',
      range: '30d',
    };
    expect(read(writeFilters(filters).toString())).toEqual(filters);
  });
});
