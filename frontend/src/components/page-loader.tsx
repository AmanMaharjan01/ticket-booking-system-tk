import { Loader2 } from 'lucide-react';

/** Suspense fallback shown while a lazily loaded route chunk downloads. */
export function PageLoader() {
  return (
    <div role="status" className="flex min-h-[50vh] items-center justify-center text-slate-500">
      <Loader2 aria-hidden className="size-6 animate-spin" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
