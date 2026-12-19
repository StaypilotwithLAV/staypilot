import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../lib/useResource';
import { api } from '../lib/api';
import type { ActivityEntry, Booking, CleaningTask, MaintenanceTicket } from '../lib/types';
import { formatCurrency, formatDate, formatDateTime, initials, nightsBetween, relativeDayLabel, timeAgo, titleCase } from '../lib/format';
import {
  BOOKING_STATUS, BOOKING_SOURCES, CLEANING_STATUS, CLEANING_TYPES, MAINTENANCE_STATUS, PRIORITIES,
  bookingStatusTone, cleaningStatusTone, maintenanceStatusTone, priorityBar, priorityTone,
} from '../lib/status';
import {
  Avatar, Badge, Card, CardHeader, EmptyState, ErrorState, ListSkeleton, PageHeader, StatCard, cn,
} from '../components/ui';
import {
  IconAlert, IconArrowUpRight, IconBox, IconCalendar, IconCheckCircle, IconClock, IconHome,
  IconReceipt, IconRefresh, IconSparkles, IconTrendUp, IconWrench,
} from '../components/icons';

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function PanelLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 transition-colors hover:text-teal-800"
    >
      {label}
      <IconArrowUpRight className="h-3.5 w-3.5" />
    </Link>
  );
}

function CheckInRow({ booking, kind }: { booking: Booking; kind: 'in' | 'out' }) {
  const date = kind === 'in' ? booking.checkIn : booking.checkOut;
  const rel = relativeDayLabel(date);
  const relTone = rel.tone === 'today' ? 'teal' : rel.tone === 'soon' ? 'amber' : rel.tone === 'late' ? 'rose' : 'slate';
  const nights = nightsBetween(booking.checkIn, booking.checkOut);

  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <Avatar name={booking.guestName} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-navy-900">{booking.guestName}</p>
        <p className="truncate text-xs text-slate-500">
          {booking.propertyName} · {nights} night{nights === 1 ? '' : 's'} · {booking.guests} guest{booking.guests === 1 ? '' : 's'}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <Badge tone={relTone}>{rel.label}</Badge>
        <span className="text-[11px] text-slate-400">{formatDate(date)}</span>
      </div>
    </li>
  );
}

function CleaningRow({ task }: { task: CleaningTask }) {
  const overdue = task.status !== 'done' && Date.parse(task.scheduledFor) < Date.now();
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <div className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
        overdue ? 'bg-rose-50 text-rose-600' : 'bg-teal-50 text-teal-600',
      )}>
        <IconSparkles className="h-4.5 w-4.5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-navy-900">{task.propertyName}</p>
        <p className="truncate text-xs text-slate-500">
          {CLEANING_TYPES[task.type] || titleCase(task.type)}
          {task.assignee ? ` · ${task.assignee}` : ' · Unassigned'}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn('text-xs font-medium', overdue ? 'text-rose-600' : 'text-slate-600')}>
          {overdue ? 'Overdue' : formatDateTime(task.scheduledFor)}
        </span>
        <Badge tone={cleaningStatusTone(task.status)}>{CLEANING_STATUS[task.status]}</Badge>
      </div>
    </li>
  );
}

function MaintenanceRow({ ticket }: { ticket: MaintenanceTicket }) {
  return (
    <li className="relative flex items-center gap-3 px-5 py-3">
      <span className={cn('absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full', priorityBar(ticket.priority))} />
      <div className="min-w-0 flex-1 pl-2">
        <p className="truncate text-sm font-semibold text-navy-900">{ticket.title}</p>
        <p className="truncate text-xs text-slate-500">
          {ticket.propertyName} · {titleCase(ticket.category)} · reported {formatDate(ticket.reportedAt)}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <Badge tone={priorityTone(ticket.priority)} dot>{PRIORITIES[ticket.priority]}</Badge>
        <Badge tone={maintenanceStatusTone(ticket.status)}>{MAINTENANCE_STATUS[ticket.status]}</Badge>
      </div>
    </li>
  );
}

function activityIcon(type: string) {
  switch (type) {
    case 'booking': return <IconCalendar className="h-4 w-4" />;
    case 'cleaning': return <IconSparkles className="h-4 w-4" />;
    case 'maintenance': return <IconWrench className="h-4 w-4" />;
    case 'inventory': return <IconBox className="h-4 w-4" />;
    case 'property': return <IconHome className="h-4 w-4" />;
    default: return <IconCheckCircle className="h-4 w-4" />;
  }
}

function ActivityRow({ entry }: { entry: ActivityEntry }) {
  return (
    <li className="flex gap-3 px-5 py-3">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        {activityIcon(entry.type)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug text-navy-900">{entry.message}</p>
        <p className="mt-0.5 text-xs text-slate-400">{entry.actor} · {timeAgo(entry.at)}</p>
      </div>
      <span className="mt-1 shrink-0 text-[11px] text-slate-400">{formatDateTime(entry.at)}</span>
    </li>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource(() => api.dashboard());

  const firstName = user?.name.split(' ')[0] ?? 'there';
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const stats = data?.stats;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        subtitle={`${today} · Here's what's happening across your portfolio.`}
        actions={
          <button
            type="button"
            onClick={() => void reload()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-navy-800 transition-colors hover:bg-slate-50"
          >
            <IconRefresh className={cn('h-4 w-4', loading && 'animate-spin')} />
            Refresh
          </button>
        }
      />

      {error && !data ? (
        <Card>
          <ErrorState message={error} onRetry={() => void reload()} />
        </Card>
      ) : (
        <div className="space-y-5">
          {/* KPI cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              label="Properties"
              value={stats?.properties ?? '—'}
              hint={stats ? `${stats.activeProperties} active · ${stats.setupProperties} in setup` : undefined}
              icon={<IconHome className="h-4.5 w-4.5" />}
              tone="navy"
              loading={loading && !stats}
              accent
            />
            <StatCard
              label="Upcoming check-ins"
              value={stats?.upcomingCheckIns ?? '—'}
              hint="Next 7 days"
              icon={<IconCalendar className="h-4.5 w-4.5" />}
              tone="teal"
              loading={loading && !stats}
            />
            <StatCard
              label="Upcoming check-outs"
              value={stats?.upcomingCheckOuts ?? '—'}
              hint="Next 3 days"
              icon={<IconClock className="h-4.5 w-4.5" />}
              tone="teal"
              loading={loading && !stats}
            />
            <StatCard
              label="Open cleaning tasks"
              value={stats?.openCleaning ?? '—'}
              hint={stats ? (stats.overdueCleaning > 0 ? `${stats.overdueCleaning} overdue — needs attention` : 'Nothing overdue') : undefined}
              icon={<IconSparkles className="h-4.5 w-4.5" />}
              tone={stats && stats.overdueCleaning > 0 ? 'amber' : 'teal'}
              loading={loading && !stats}
            />
            <StatCard
              label="Maintenance alerts"
              value={stats?.openMaintenance ?? '—'}
              hint={stats ? `${stats.urgentMaintenance} high priority` : undefined}
              icon={<IconAlert className="h-4.5 w-4.5" />}
              tone={stats && stats.urgentMaintenance > 0 ? 'rose' : 'slate'}
              loading={loading && !stats}
            />
            <StatCard
              label="Revenue this month"
              value={stats ? formatCurrency(stats.revenueThisMonth, 'EUR', true) : '—'}
              hint={stats ? `${stats.bookingsThisMonth} booking${stats.bookingsThisMonth === 1 ? '' : 's'} this month` : undefined}
              icon={<IconTrendUp className="h-4.5 w-4.5" />}
              tone="green"
              loading={loading && !stats}
            />
          </div>

          {/* Three-column row */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            {/* Check-ins */}
            <Card className="overflow-hidden">
              <CardHeader
                title="Upcoming check-ins"
                subtitle="Arrivals to prepare for"
                icon={<IconCalendar className="h-4.5 w-4.5" />}
                action={<PanelLink to="/bookings" label="View all" />}
              />
              {loading && !data ? <ListSkeleton rows={4} /> : error && !data ? (
                <ErrorState message={error} onRetry={() => void reload()} />
              ) : data && data.checkIns.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                  {data.checkIns.map((b) => <CheckInRow key={b.id} booking={b} kind="in" />)}
                </ul>
              ) : (
                <EmptyState
                  icon={<IconCalendar className="h-5.5 w-5.5" />}
                  title="No upcoming arrivals"
                  description="New confirmed bookings will appear here as their check-in date approaches."
                />
              )}
            </Card>

            {/* Check-outs */}
            <Card className="overflow-hidden">
              <CardHeader
                title="Upcoming check-outs"
                subtitle="Departures and turnovers ahead"
                icon={<IconClock className="h-4.5 w-4.5" />}
                action={<PanelLink to="/bookings" label="View all" />}
              />
              {loading && !data ? <ListSkeleton rows={4} /> : error && !data ? (
                <ErrorState message={error} onRetry={() => void reload()} />
              ) : data && data.checkOuts.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                  {data.checkOuts.map((b) => <CheckInRow key={b.id} booking={b} kind="out" />)}
                </ul>
              ) : (
                <EmptyState
                  icon={<IconClock className="h-5.5 w-5.5" />}
                  title="No upcoming departures"
                  description="Guest departures will show up here so you can line up cleaning turns."
                />
              )}
            </Card>

            {/* Cleaning */}
            <Card className="overflow-hidden">
              <CardHeader
                title="Cleaning tasks"
                subtitle="Open turns and inspections"
                icon={<IconSparkles className="h-4.5 w-4.5" />}
                action={<PanelLink to="/cleaning" label="View all" />}
              />
              {loading && !data ? <ListSkeleton rows={4} /> : error && !data ? (
                <ErrorState message={error} onRetry={() => void reload()} />
              ) : data && data.cleaningTasks.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                  {data.cleaningTasks.map((t) => <CleaningRow key={t.id} task={t} />)}
                </ul>
              ) : (
                <EmptyState
                  icon={<IconSparkles className="h-5.5 w-5.5" />}
                  title="All caught up"
                  description="There are no open cleaning tasks right now."
                />
              )}
            </Card>
          </div>

          {/* Maintenance + activity */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card className="overflow-hidden">
              <CardHeader
                title="Maintenance alerts"
                subtitle="Open tickets by priority"
                icon={<IconAlert className="h-4.5 w-4.5" />}
                action={<PanelLink to="/maintenance" label="View all" />}
              />
              {loading && !data ? <ListSkeleton rows={4} /> : error && !data ? (
                <ErrorState message={error} onRetry={() => void reload()} />
              ) : data && data.maintenanceAlerts.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                  {data.maintenanceAlerts.map((t) => <MaintenanceRow key={t.id} ticket={t} />)}
                </ul>
              ) : (
                <EmptyState
                  icon={<IconWrench className="h-5.5 w-5.5" />}
                  title="No open tickets"
                  description="Maintenance issues reported at your properties will be listed here."
                />
              )}
            </Card>

            <Card className="overflow-hidden xl:col-span-2">
              <CardHeader
                title="Recent activity"
                subtitle="Latest changes across the workspace"
                icon={<IconReceipt className="h-4.5 w-4.5" />}
              />
              {loading && !data ? <ListSkeleton rows={5} /> : error && !data ? (
                <ErrorState message={error} onRetry={() => void reload()} />
              ) : data && data.activity.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                  {data.activity.map((a) => <ActivityRow key={a.id} entry={a} />)}
                </ul>
              ) : (
                <EmptyState
                  icon={<IconReceipt className="h-5.5 w-5.5" />}
                  title="No recent activity"
                  description="Actions like editing a booking or completing a cleaning task will be logged here."
                />
              )}
            </Card>
          </div>

          {/* Quick links */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { to: '/bookings', label: 'Manage bookings', hint: 'Arrivals, departures and statuses', icon: <IconCalendar className="h-5 w-5" /> },
              { to: '/cleaning', label: 'Cleaning board', hint: 'Move turns from to-do to done', icon: <IconSparkles className="h-5 w-5" /> },
              { to: '/inventory', label: 'Check stock', hint: 'Spot low supplies before turnover', icon: <IconBox className="h-5 w-5" /> },
            ].map((q) => (
              <Link
                key={q.to}
                to={q.to}
                className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-card transition-all hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-pop"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 transition-colors group-hover:bg-teal-600 group-hover:text-white">
                  {q.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-navy-900">{q.label}</span>
                  <span className="block truncate text-xs text-slate-500">{q.hint}</span>
                </span>
                <IconArrowUpRight className="h-4 w-4 text-slate-400 transition-colors group-hover:text-teal-600" />
              </Link>
            ))}
          </div>
        </div>
      )}
      {stats && data && data.activity.length > 0 && stats.overdueCleaning > 0 && (
        <p className="mt-4 text-xs text-slate-500">
          Tip: {stats.overdueCleaning} cleaning task{stats.overdueCleaning === 1 ? ' is' : 's are'} past their scheduled time — open the cleaning board to reassign or complete them.
        </p>
      )}
    </div>
  );
}
