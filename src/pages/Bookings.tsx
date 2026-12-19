import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type { Booking, BookingSource, BookingStatus, Property } from '../lib/types';
import { formatCurrency, formatDate, nightsBetween, todayInput } from '../lib/format';
import { BOOKING_SOURCES, BOOKING_STATUS, bookingStatusTone } from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Modal,
  PageHeader, Skeleton, StatCard, cn,
} from '../components/ui';
import {
  IconArrowUpRight, IconCalendar, IconClock, IconEdit, IconPlus, IconReceipt, IconSearch, IconTrash, IconTrendUp, IconUsers,
} from '../components/icons';
import type { Tone } from '../lib/status';

interface FormState {
  propertyId: string;
  guestName: string;
  guestEmail: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  source: BookingSource;
  status: BookingStatus;
  totalAmount: string;
  notes: string;
}

const SOURCE_TONES: Record<string, Tone> = {
  direct: 'teal',
  airbnb: 'rose',
  booking_com: 'navy',
  vrbo: 'violet',
  other: 'slate',
};

const STATUS_FILTERS: Array<'all' | BookingStatus> = ['all', 'confirmed', 'pending', 'checked_in', 'checked_out', 'cancelled'];

function emptyForm(): FormState {
  return {
    propertyId: '', guestName: '', guestEmail: '', checkIn: todayInput(1), checkOut: todayInput(4),
    guests: '2', source: 'direct', status: 'confirmed', totalAmount: '', notes: '',
  };
}

function toForm(b: Booking): FormState {
  return {
    propertyId: b.propertyId, guestName: b.guestName, guestEmail: b.guestEmail || '',
    checkIn: b.checkIn.slice(0, 10), checkOut: b.checkOut.slice(0, 10), guests: String(b.guests),
    source: b.source, status: b.status, totalAmount: String(b.totalAmount), notes: b.notes || '',
  };
}

function TableSkeleton() {
  return (
    <Card className="overflow-hidden" >
      <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading bookings">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-9 w-9 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-1/4" />
              <Skeleton className="h-2.5 w-1/5" />
            </div>
            <Skeleton className="hidden h-3 w-32 sm:block" />
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="hidden h-3 w-16 md:block" />
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function Bookings() {
  const toast = useToast();
  const { data, loading, error, reload } = useResource(async () => {
    const [bookings, properties] = await Promise.all([api.bookings.list(), api.properties.list()]);
    return { bookings, properties };
  });

  const bookings = data?.bookings ?? [];
  const properties = data?.properties ?? [];

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | BookingSource>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Booking | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [totalTouched, setTotalTouched] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Booking | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const today = todayInput();

  const stats = useMemo(() => ({
    total: bookings.length,
    upcoming: bookings.filter((b) => ['confirmed', 'pending'].includes(b.status) && b.checkIn.slice(0, 10) >= today).length,
    inHouse: bookings.filter((b) => b.status === 'checked_in').length,
    value: bookings.filter((b) => b.status !== 'cancelled').reduce((sum, b) => sum + b.totalAmount, 0),
  }), [bookings, today]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: bookings.length };
    for (const b of bookings) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [bookings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (sourceFilter !== 'all' && b.source !== sourceFilter) return false;
      if (!q) return true;
      return [b.guestName, b.guestEmail, b.propertyName].some((v) => (v || '').toLowerCase().includes(q));
    }).sort((a, b) => b.checkIn.localeCompare(a.checkIn));
  }, [bookings, search, statusFilter, sourceFilter]);

  const selectedProperty = properties.find((p) => p.id === form.propertyId);
  const formNights = nightsBetween(form.checkIn, form.checkOut);
  const suggestedTotal = selectedProperty && formNights > 0 ? selectedProperty.nightlyRate * formNights : 0;

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setTotalTouched(false);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (b: Booking) => {
    setEditing(b);
    setForm(toForm(b));
    setTotalTouched(true);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => { if (!saving) setModalOpen(false); };

  function patch(next: Partial<FormState>) {
    const merged = { ...form, ...next };
    if (!totalTouched) {
      const p = properties.find((x) => x.id === merged.propertyId);
      const n = nightsBetween(merged.checkIn, merged.checkOut);
      if (p && n > 0) merged.totalAmount = String(p.nightlyRate * n);
    }
    setForm(merged);
    setFieldErrors((fe) => {
      const copy = { ...fe };
      for (const k of Object.keys(next)) delete copy[k];
      return copy;
    });
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    const payload = {
      propertyId: form.propertyId, guestName: form.guestName, guestEmail: form.guestEmail,
      checkIn: form.checkIn, checkOut: form.checkOut, guests: Number(form.guests),
      source: form.source, status: form.status, totalAmount: Number(form.totalAmount), notes: form.notes,
    };
    try {
      if (editing) {
        await api.bookings.update(editing.id, payload);
        toast.success(`Booking for ${form.guestName.trim()} updated.`);
      } else {
        await api.bookings.create(payload);
        toast.success(`Booking for ${form.guestName.trim()} created.`);
      }
      setModalOpen(false);
      await reload(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFieldErrors(err.fields);
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.bookings.remove(deleting.id);
      toast.success(`Booking for ${deleting.guestName} deleted.`);
      setDeleting(null);
      await reload(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasFilters = search.trim() !== '' || statusFilter !== 'all' || sourceFilter !== 'all';

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Bookings"
        subtitle="Every reservation across your portfolio, from enquiry to checkout."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reload()} loading={loading && !!data}>
              Refresh
            </Button>
            <Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New booking</Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Total bookings" value={loading && !data ? '—' : stats.total} icon={<IconReceipt className="h-4.5 w-4.5" />} tone="navy" loading={loading && !data} />
        <StatCard label="Upcoming stays" value={loading && !data ? '—' : stats.upcoming} hint="Confirmed arrivals ahead" icon={<IconCalendar className="h-4.5 w-4.5" />} tone="teal" loading={loading && !data} />
        <StatCard label="Currently in-house" value={loading && !data ? '—' : stats.inHouse} hint="Guests checked in now" icon={<IconUsers className="h-4.5 w-4.5" />} tone="green" loading={loading && !data} />
        <StatCard label="Active booking value" value={loading && !data ? '—' : formatCurrency(stats.value, 'EUR', true)} hint="Excludes cancelled bookings" icon={<IconTrendUp className="h-4.5 w-4.5" />} tone="teal" loading={loading && !data} />
      </div>

      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative w-full sm:w-72">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search guest, email or property…"
              aria-label="Search bookings"
              className="input pl-10"
            />
          </div>
          <select
            className="input sm:w-48"
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | BookingSource)}
          >
            <option value="all">All sources</option>
            {Object.entries(BOOKING_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by booking status">
          {STATUS_FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={statusFilter === key}
              onClick={() => setStatusFilter(key)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium transition-colors',
                statusFilter === key
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
              )}
            >
              {key === 'all' ? 'All' : BOOKING_STATUS[key]}
              <span className={cn(
                'rounded-full px-1.5 py-px text-[11px] font-semibold',
                statusFilter === key ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500',
              )}>
                {counts[key] ?? 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <TableSkeleton />
      ) : error && !data ? (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      ) : bookings.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconCalendar className="h-6 w-6" />}
            title="No bookings yet"
            description="Add your first reservation to coordinate check-ins, check-outs and cleaning turns."
            action={<Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate} disabled={properties.length === 0}>New booking</Button>}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconSearch className="h-6 w-6" />}
            title="No bookings match your filters"
            description="Adjust the search or filters to see more reservations."
            action={<Button variant="secondary" onClick={() => { setSearch(''); setStatusFilter('all'); setSourceFilter('all'); }}>Clear filters</Button>}
          />
        </Card>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500">
            Showing {filtered.length} of {bookings.length} booking{bookings.length === 1 ? '' : 's'}{hasFilters ? ' (filtered)' : ''}
          </p>

          {/* Desktop table */}
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="px-5 py-3 font-semibold">Guest</th>
                    <th className="px-4 py-3 font-semibold">Property</th>
                    <th className="px-4 py-3 font-semibold">Stay</th>
                    <th className="px-4 py-3 font-semibold">Source</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Total</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((b) => {
                    const nights = nightsBetween(b.checkIn, b.checkOut);
                    return (
                      <tr key={b.id} className="transition-colors hover:bg-slate-50/60">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <Avatar name={b.guestName} />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-navy-900">{b.guestName}</p>
                              <p className="truncate text-xs text-slate-500">{b.guestEmail || 'No email on file'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="truncate text-[13px] font-medium text-navy-900">{b.propertyName}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{b.guests} guest{b.guests === 1 ? '' : 's'}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-navy-900">
                            {formatDate(b.checkIn)}
                            <IconArrowUpRight className="h-3.5 w-3.5 rotate-45 text-slate-400" />
                            {formatDate(b.checkOut)}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">{nights} night{nights === 1 ? '' : 's'}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge tone={SOURCE_TONES[b.source] ?? 'slate'}>{BOOKING_SOURCES[b.source] ?? b.source}</Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge tone={bookingStatusTone(b.status)} dot>{BOOKING_STATUS[b.status] ?? b.status}</Badge>
                        </td>
                        <td className="px-4 py-3.5 text-right text-[13px] font-semibold text-navy-900">
                          {formatCurrency(b.totalAmount, 'EUR')}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton label={`Edit booking for ${b.guestName}`} onClick={() => openEdit(b)}>
                              <IconEdit className="h-4 w-4" />
                            </IconButton>
                            <IconButton label={`Delete booking for ${b.guestName}`} onClick={() => setDeleting(b)} className="hover:bg-rose-50 hover:text-rose-600">
                              <IconTrash className="h-4 w-4" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {filtered.map((b) => {
              const nights = nightsBetween(b.checkIn, b.checkOut);
              return (
                <Card key={b.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={b.guestName} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-navy-900">{b.guestName}</p>
                        <p className="truncate text-xs text-slate-500">{b.propertyName}</p>
                      </div>
                    </div>
                    <Badge tone={bookingStatusTone(b.status)} dot>{BOOKING_STATUS[b.status]}</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5"><IconClock className="h-3.5 w-3.5 text-slate-400" />{formatDate(b.checkIn)} → {formatDate(b.checkOut)}</span>
                    <span>{nights} night{nights === 1 ? '' : 's'}</span>
                    <Badge tone={SOURCE_TONES[b.source] ?? 'slate'}>{BOOKING_SOURCES[b.source]}</Badge>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-sm font-semibold text-navy-900">{formatCurrency(b.totalAmount, 'EUR')}</span>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" icon={<IconEdit className="h-3.5 w-3.5" />} onClick={() => openEdit(b)}>Edit</Button>
                      <IconButton label={`Delete booking for ${b.guestName}`} onClick={() => setDeleting(b)} className="hover:bg-rose-50 hover:text-rose-600">
                        <IconTrash className="h-4 w-4" />
                      </IconButton>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        busy={saving}
        size="lg"
        title={editing ? `Edit booking — ${editing.guestName}` : 'New booking'}
        subtitle={editing ? 'Keep guest, stay and pricing details up to date.' : 'Reserve a property for an upcoming stay.'}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
            <Button type="submit" form="booking-form" loading={saving}>{editing ? 'Save changes' : 'Create booking'}</Button>
          </>
        }
      >
        <form id="booking-form" onSubmit={onSubmit} noValidate className="space-y-5">
          {formError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{formError}</div>
          )}

          <Field label="Property" htmlFor="b-property" error={fieldErrors.propertyId}>
            <select id="b-property" className="input" value={form.propertyId} onChange={(e) => patch({ propertyId: e.target.value })} aria-invalid={fieldErrors.propertyId ? 'true' : undefined}>
              <option value="">Select a property…</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.name} — {formatCurrency(p.nightlyRate, 'EUR')}/night</option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Guest name" htmlFor="b-guest" error={fieldErrors.guestName}>
              <input id="b-guest" className="input" value={form.guestName} onChange={(e) => patch({ guestName: e.target.value })}
                placeholder="e.g. Sofia Almeida" aria-invalid={fieldErrors.guestName ? 'true' : undefined} />
            </Field>
            <Field label="Guest email" htmlFor="b-email" error={fieldErrors.guestEmail}>
              <input id="b-email" type="email" className="input" value={form.guestEmail} onChange={(e) => patch({ guestEmail: e.target.value })}
                placeholder="guest@example.com" aria-invalid={fieldErrors.guestEmail ? 'true' : undefined} />
            </Field>
            <Field label="Check-in" htmlFor="b-in" error={fieldErrors.checkIn}>
              <input id="b-in" type="date" className="input" value={form.checkIn} onChange={(e) => patch({ checkIn: e.target.value })} aria-invalid={fieldErrors.checkIn ? 'true' : undefined} />
            </Field>
            <Field label="Check-out" htmlFor="b-out" error={fieldErrors.checkOut}>
              <input id="b-out" type="date" className="input" value={form.checkOut} onChange={(e) => patch({ checkOut: e.target.value })} aria-invalid={fieldErrors.checkOut ? 'true' : undefined} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Field label="Guests" htmlFor="b-guests" error={fieldErrors.guests}>
              <input id="b-guests" type="number" min={1} max={40} className="input" value={form.guests} onChange={(e) => patch({ guests: e.target.value })} aria-invalid={fieldErrors.guests ? 'true' : undefined} />
            </Field>
            <Field label="Source" htmlFor="b-source" error={fieldErrors.source}>
              <select id="b-source" className="input" value={form.source} onChange={(e) => patch({ source: e.target.value as BookingSource })}>
                {Object.entries(BOOKING_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Status" htmlFor="b-status" error={fieldErrors.status} className="col-span-2 sm:col-span-1">
              <select id="b-status" className="input" value={form.status} onChange={(e) => patch({ status: e.target.value as BookingStatus })}>
                {Object.entries(BOOKING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>

          <Field
            label="Total amount (€)"
            htmlFor="b-total"
            error={fieldErrors.totalAmount}
            hint={suggestedTotal > 0 ? `Suggested: ${formatCurrency(suggestedTotal, 'EUR')} for ${formNights} night${formNights === 1 ? '' : 's'} at the property's nightly rate.` : 'Enter the total agreed for this stay.'}
          >
            <div className="flex gap-2">
              <input id="b-total" type="number" min={0} max={1000000} step={1} className="input" value={form.totalAmount}
                onChange={(e) => { setTotalTouched(true); patch({ totalAmount: e.target.value }); }}
                aria-invalid={fieldErrors.totalAmount ? 'true' : undefined} />
              {suggestedTotal > 0 && (
                <Button variant="secondary" size="sm" className="h-10 shrink-0 rounded-xl" onClick={() => { setTotalTouched(true); patch({ totalAmount: String(suggestedTotal) }); }}>
                  Use suggested
                </Button>
              )}
            </div>
          </Field>

          <Field label="Internal notes" htmlFor="b-notes" error={fieldErrors.notes} hint="Special requests, arrival time, early checkout — never shown to guests in StayPilot.">
            <textarea id="b-notes" rows={3} className="input resize-y" value={form.notes} onChange={(e) => patch({ notes: e.target.value })}
              placeholder="e.g. Late arrival around 23:00, parking spot 12…" />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title={`Delete booking for ${deleting?.guestName ?? 'guest'}?`}
        message="This removes the reservation from your calendar and dashboard. Linked cleaning tasks stay in place but lose their booking link. This cannot be undone."
        confirmLabel="Delete booking"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
