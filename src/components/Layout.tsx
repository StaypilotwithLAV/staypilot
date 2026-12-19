import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Avatar, cn, IconButton } from './ui';
import {
  IconBox, IconCalendar, IconDashboard, IconHome, IconLogout, IconMenu, IconSettings,
  IconSparkles, IconWrench, IconX,
} from './icons';

const NAV = [
  { to: '/', label: 'Dashboard', icon: IconDashboard, end: true },
  { to: '/properties', label: 'Properties', icon: IconHome },
  { to: '/bookings', label: 'Bookings', icon: IconCalendar },
  { to: '/cleaning', label: 'Cleaning', icon: IconSparkles },
  { to: '/maintenance', label: 'Maintenance', icon: IconWrench },
  { to: '/inventory', label: 'Inventory', icon: IconBox },
  { to: '/settings', label: 'Settings', icon: IconSettings },
];

export function BrandMark({ size = 'md', dark = false }: { size?: 'sm' | 'md' | 'lg'; dark?: boolean }) {
  const box = size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-2xl' : 'h-9 w-9 rounded-xl';
  return (
    <div className="flex items-center gap-2.5">
      <div className={cn(box, 'flex shrink-0 items-center justify-center bg-gradient-to-br from-teal-400 to-teal-600 shadow-sm shadow-teal-950/30')}>
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%] text-white" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3.5 20 19l-8-4-8 4L12 3.5Z" />
          <path d="M12 3.5V15" />
        </svg>
      </div>
      <div className="leading-tight">
        <span className={cn(size === 'lg' ? 'text-xl' : 'text-[15px]', 'font-bold tracking-tight', dark ? 'text-navy-900' : 'text-white')}>
          StayPilot
        </span>
        {size !== 'sm' && (
          <span className={cn('block text-[10px] font-medium tracking-wide uppercase', dark ? 'text-slate-500' : 'text-navy-300/80')}>
            Hospitality Ops
          </span>
        )}
      </div>
    </div>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-navy-900 text-navy-200">
      <div className="px-5 pt-5 pb-4">
        <BrandMark />
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Main navigation">
        <p className="px-3 pb-1.5 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-navy-400">Workspace</p>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) => cn(
              'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
              isActive
                ? 'bg-white/[0.09] text-white'
                : 'text-navy-300 hover:bg-white/[0.05] hover:text-white',
            )}
          >
            {({ isActive }) => (
              <>
                <span className={cn('absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full transition-opacity', isActive ? 'bg-teal-400 opacity-100' : 'opacity-0')} />
                <Icon className={cn('h-[18px] w-[18px] transition-colors', isActive ? 'text-teal-300' : 'text-navy-400 group-hover:text-navy-200')} />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mx-3 mb-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5">
        <div className="flex items-center gap-3">
          <Avatar name={user?.name || 'Guest'} className="bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/30" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{user?.name}</p>
            <p className="truncate text-[11.5px] text-navy-300">{user?.role}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-white/[0.07] px-3 py-2 text-[13px] font-medium text-navy-100 transition-colors hover:bg-teal-500 hover:text-white disabled:opacity-60"
        >
          <IconLogout className="h-4 w-4" />
          {loggingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </div>
  );
}

export default function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user } = useAuth();
  const location = useLocation();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <SidebarBody />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 bg-navy-950/55 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-pop animate-fade-in">
            <SidebarBody onNavigate={() => setMobileOpen(false)} />
            <IconButton
              label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 text-navy-200 hover:bg-white/10 hover:text-white"
            >
              <IconX className="h-5 w-5" />
            </IconButton>
          </div>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Mobile topbar */}
        <header className="sticky top-0 z-20 flex h-15 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2">
            <IconButton label="Open navigation" onClick={() => setMobileOpen(true)} className="-ml-1.5 text-navy-800">
              <IconMenu className="h-5.5 w-5.5" />
            </IconButton>
            <BrandMark size="sm" dark />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium text-slate-500">{current?.label ?? 'StayPilot'}</span>
            <Avatar name={user?.name || 'Guest'} className="h-8 w-8" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
