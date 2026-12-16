import { cn } from '@/lib/utils';

import type { BookingStatus } from '../api';

const STYLES: Record<BookingStatus, { label: string; className: string }> = {
  CONFIRMED: {
    label: 'Confirmed',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  PENDING: { label: 'Processing', className: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  FAILED: { label: 'Payment failed', className: 'bg-red-50 text-red-700 ring-red-600/20' },
  EXPIRED: { label: 'Expired', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' },
};

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const { label, className } = STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
        className,
      )}
    >
      {label}
    </span>
  );
}
