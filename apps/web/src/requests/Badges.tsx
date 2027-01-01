import type { RiskLevel } from '../types';
import type { DisplayStatus } from './displayStatus';

const pill = 'inline-block whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold';

const STATUS: Record<DisplayStatus, { label: string; className: string }> = {
  pending: { label: 'Pending', className: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved', className: 'bg-green-50 text-green-700' },
  active: { label: 'Active', className: 'bg-green-50 text-green-700' },
  rejected: { label: 'Rejected', className: 'bg-red-50 text-red-700' },
  revoked: { label: 'Revoked', className: 'bg-red-50 text-red-700' },
  expired: { label: 'Expired', className: 'bg-stone-100 text-stone-600' },
  cancelled: { label: 'Cancelled', className: 'bg-stone-100 text-stone-600' },
};

export function StatusBadge({ status }: { status: DisplayStatus }) {
  const { label, className } = STATUS[status];
  return <span className={`${pill} ${className}`}>{label}</span>;
}

const RISK: Record<RiskLevel, { label: string; className: string }> = {
  low: { label: 'Low risk', className: 'bg-green-50 text-green-700' },
  medium: { label: 'Medium risk', className: 'bg-amber-100 text-amber-800' },
  high: { label: 'High risk', className: 'bg-red-50 text-red-700' },
};

export function RiskBadge({ risk }: { risk: RiskLevel }) {
  const { label, className } = RISK[risk];
  return <span className={`${pill} ${className}`}>{label}</span>;
}

/** Amber: something needs attention, for example a blocked request. */
export function AmberBadge({ children }: { children: string }) {
  return <span className={`${pill} bg-amber-100 text-amber-800`}>{children}</span>;
}

/** Grey: the AI review is advice only, and arrives in milestone 4. */
export function GreyBadge({ children }: { children: string }) {
  return <span className={`${pill} bg-stone-100 font-medium text-stone-600`}>{children}</span>;
}
