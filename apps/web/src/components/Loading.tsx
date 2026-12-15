/** <output> has the ARIA role "status", so screen readers announce it. */
export function Loading() {
  return <output className="block p-8 text-muted">Loading…</output>;
}
