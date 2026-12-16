import { Ticket, UserRound } from 'lucide-react';
import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';

import { PageLoader } from '@/components/page-loader';
import { getUserDisplayName } from '@/lib/user';
import { cn } from '@/lib/utils';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-md px-3 py-2 text-sm font-medium',
    isActive ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:text-slate-900',
  );

export function RootLayout() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-4 px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <Ticket aria-hidden className="size-5 text-indigo-600" />
            TechKraft Tickets
          </Link>
          <nav aria-label="Main" className="flex gap-1">
            <NavLink to="/" end className={navClass}>
              Events
            </NavLink>
            <NavLink to="/bookings" className={navClass}>
              My bookings
            </NavLink>
          </nav>
          <span
            className="ml-auto hidden items-center gap-1.5 text-sm text-slate-500 sm:flex"
            title="Users are mocked: this id is stored in your browser"
          >
            <UserRound aria-hidden className="size-4" />
            {getUserDisplayName()}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
