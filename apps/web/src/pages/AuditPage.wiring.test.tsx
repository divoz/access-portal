import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { api } from '../api';
import { auditEvent, TOM } from '../test/auditEvents';
import { renderRoutes } from '../test/render';
import { AuditPage } from './AuditPage';

vi.mock('../api', () => import('../test/fakeApi'));

// The page with the real auditSearchParams: fails until the maintainer has
// written it.
it('calls the API with the query string for the filters in the URL', async () => {
  vi.mocked(api).mockResolvedValue({
    events: [auditEvent('e1')],
    nextCursor: null,
  });
  renderRoutes([{ path: '/admin/audit', element: <AuditPage /> }], {
    at: `/admin/audit?actorId=${TOM}&actorName=Tom&action=decision.&range=all`,
  });
  await screen.findByRole('table', {}, { timeout: 500 });
  const [path] = vi.mocked(api).mock.calls[0];
  const url = new URL(path, 'http://x');
  expect(url.pathname).toBe('/admin/audit-events');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    actorId: TOM,
    action: 'decision.',
  });
});
