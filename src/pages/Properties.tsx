import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type { Property, PropertyStatus, PropertyType } from '../lib/types';
import { formatCurrency } from '../lib/format';
import { PROPERTY_STATUS, PROPERTY_TYPES, propertyStatusTone } from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Modal,
  PageHeader, Skeleton, cn,
} from '../components/ui';
import {
  IconBath, IconBed, IconBuilding, IconEdit, IconHome, IconLocation, IconPlus, IconSearch,
  IconTrash, IconUsers,
} from '../components/icons';

interface FormState {
  name: string;
  code: string;
  type: PropertyType;
  status: PropertyStatus;
  address: string;
  city: string;
  country: string;
  bedrooms: string;
  bathrooms: string;
  maxGuests: string;
  nightlyRate: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  name: '', code: '', type: 'apartment', status: 'active', address: '', city: '', country: '',
  bedrooms: '1', bathrooms: '1', maxGuests: '2', nightlyRate: '120', notes: '',
};

const STATUS_FILTERS: Array<{ key: 'all' | PropertyStatus; label: string }> = [
  { key: 'all', label: 'All properties' },
  { key: 'active', label: 'Active' },
  { key: 'setup', label: 'Setup' },
  { key: 'inactive', label: 'Inactive' },
];

function toForm(p: Property): FormState {
  return {
    name: p.name, code: p.code, type: p.type, status: p.status, address: p.address || '',
    city: p.city, country: p.country, bedrooms: String(p.bedrooms), bathrooms: String(p.bathrooms),
    maxGuests: String(p.maxGuests), nightlyRate: String(p.nightlyRate), notes: p.notes || '',
  };
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading properties">
      {Array.from({ length: 6 }).map((_, i) => (
        <Card key={i} className="p-5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-11 w-11 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-2.5 w-1/3" />
            </div>
          </div>
          <Skeleton className="mt-4 h-9 w-full" />
          <div className="mt-3 flex gap-2">
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export default function Properties() {
  const toast = useToast();
  const { data, loading, error, reload } = useResource(() => api.properties.list());
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | PropertyStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Property | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Property | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const items = data ?? [];

  const counts = useMemo(() => ({
    all: items.length,
    active: items.filter((p) => p.status === 'active').length,
    setup: items.filter((p) => p.status === 'setup').length,
    inactive: items.filter((p) => p.status === 'inactive').length,
  }), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((p) => {
      if (status !== 'all' && p.status !== status) return false;
      if (!q) return true;
      return [p.name, p.code, p.city, p.country, p.address].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [items, search, status]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Property) => {
    setEditing(p);
    setForm(toForm(p));
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((fe) => ({ ...fe, [key]: '' }));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    const payload = {
      name: form.name, code: form.code, type: form.type, status: form.status, address: form.address,
      city: form.city, country: form.country, bedrooms: Number(form.bedrooms), bathrooms: Number(form.bathrooms),
      maxGuests: Number(form.maxGuests), nightlyRate: Number(form.nightlyRate), notes: form.notes,
    };
    try {
      if (editing) {
        await api.properties.update(editing.id, payload);
        toast.success(`${form.name.trim()} updated.`);
      } else {
        await api.properties.create(payload);
        toast.success(`${form.name.trim()} added to your portfolio.`);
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
      await api.properties.remove(deleting.id);
      toast.success(`${deleting.name} and its related records were removed.`);
      setDeleting(null);
      await reload(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasFilters = search.trim() !== '' || status !== 'all';

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Properties"
        subtitle="Your managed homes, their capacity and day-to-day status."
        actions={
          <Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>
            Add property
          </Button>
        }
      />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, code or city…"
            aria-label="Search properties"
            className="input pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by status">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={status === f.key}
              onClick={() => setStatus(f.key)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium transition-colors',
                status === f.key
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
              )}
            >
              {f.label}
              <span className={cn(
                'rounded-full px-1.5 py-px text-[11px] font-semibold',
                status === f.key ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500',
              )}>
                {counts[f.key]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <GridSkeleton />
      ) : error && !data ? (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconBuilding className="h-6 w-6" />}
            title="No properties yet"
            description="Add your first vacation rental to start tracking bookings, cleaning turns and maintenance."
            action={<Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>Add property</Button>}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconSearch className="h-6 w-6" />}
            title="No properties match your filters"
            description="Try a different search term or clear the filters to see the whole portfolio."
            action={
              <Button variant="secondary" onClick={() => { setSearch(''); setStatus('all'); }}>
                Clear filters
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500">
            Showing {filtered.length} of {items.length} propert{items.length === 1 ? 'y' : 'ies'}
            {hasFilters ? ' (filtered)' : ''}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((p) => (
              <Card key={p.id} className="flex flex-col p-5 transition-shadow hover:shadow-pop">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-teal-300">
                      <IconHome className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-[15px] font-semibold text-navy-900">{p.name}</h3>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                        <span className="rounded bg-slate-100 px-1.5 py-px font-mono text-[10.5px] font-semibold text-slate-600">{p.code}</span>
                        {PROPERTY_TYPES[p.type] || p.type}
                      </p>
                    </div>
                  </div>
                  <Badge tone={propertyStatusTone(p.status)} dot>{PROPERTY_STATUS[p.status]}</Badge>
                </div>

                <p className="mt-3.5 flex items-start gap-1.5 text-[13px] text-slate-600">
                  <IconLocation className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate">{[p.address, p.city, p.country].filter(Boolean).join(', ')}</span>
                </p>

                <div className="mt-4 grid grid-cols-3 divide-x divide-slate-100 rounded-xl bg-slate-50 py-2.5 text-center">
                  <div>
                    <p className="flex items-center justify-center gap-1 text-xs text-slate-500"><IconBed className="h-3.5 w-3.5" /> Beds</p>
                    <p className="mt-0.5 text-sm font-semibold text-navy-900">{p.bedrooms}</p>
                  </div>
                  <div>
                    <p className="flex items-center justify-center gap-1 text-xs text-slate-500"><IconBath className="h-3.5 w-3.5" /> Baths</p>
                    <p className="mt-0.5 text-sm font-semibold text-navy-900">{p.bathrooms}</p>
                  </div>
                  <div>
                    <p className="flex items-center justify-center gap-1 text-xs text-slate-500"><IconUsers className="h-3.5 w-3.5" /> Guests</p>
                    <p className="mt-0.5 text-sm font-semibold text-navy-900">{p.maxGuests}</p>
                  </div>
                </div>

                <div className="mt-4 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Nightly rate</p>
                    <p className="text-lg font-semibold text-navy-900">
                      {formatCurrency(p.nightlyRate, 'EUR')}
                      <span className="text-xs font-normal text-slate-400"> / night</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Badge tone="teal">{p.stats?.upcomingStays ?? 0} upcoming stay{(p.stats?.upcomingStays ?? 0) === 1 ? '' : 's'}</Badge>
                    <Badge tone={(p.stats?.openTasks ?? 0) > 0 ? 'amber' : 'slate'}>
                      {p.stats?.openTasks ?? 0} open task{(p.stats?.openTasks ?? 0) === 1 ? '' : 's'}
                    </Badge>
                  </div>
                </div>

                {p.notes && <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">{p.notes}</p>}

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                  <Button variant="ghost" size="sm" icon={<IconEdit className="h-3.5 w-3.5" />} onClick={() => openEdit(p)}>
                    Edit
                  </Button>
                  <IconButton label={`Delete ${p.name}`} onClick={() => setDeleting(p)} className="hover:bg-rose-50 hover:text-rose-600">
                    <IconTrash className="h-4 w-4" />
                  </IconButton>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        busy={saving}
        size="lg"
        title={editing ? `Edit ${editing.name}` : 'Add a property'}
        subtitle={editing ? 'Update the details guests and cleaners rely on.' : 'Create a new home in your portfolio.'}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
            <Button type="submit" form="property-form" loading={saving}>
              {editing ? 'Save changes' : 'Add property'}
            </Button>
          </>
        }
      >
        <form id="property-form" onSubmit={onSubmit} noValidate className="space-y-5">
          {formError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Property name" htmlFor="p-name" error={fieldErrors.name} className="sm:col-span-1">
              <input id="p-name" className="input" value={form.name} onChange={(e) => set('name', e.target.value)}
                placeholder="e.g. Harbour View Loft" aria-invalid={fieldErrors.name ? 'true' : undefined} />
            </Field>
            <Field label="Property code" htmlFor="p-code" error={fieldErrors.code} hint="Short internal reference, e.g. LIS-01">
              <input id="p-code" className="input uppercase" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())}
                placeholder="LIS-01" aria-invalid={fieldErrors.code ? 'true' : undefined} />
            </Field>
            <Field label="Property type" htmlFor="p-type" error={fieldErrors.type}>
              <select id="p-type" className="input" value={form.type} onChange={(e) => set('type', e.target.value as PropertyType)}>
                {Object.entries(PROPERTY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Status" htmlFor="p-status" error={fieldErrors.status}>
              <select id="p-status" className="input" value={form.status} onChange={(e) => set('status', e.target.value as PropertyStatus)}>
                {Object.entries(PROPERTY_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Street address" htmlFor="p-address" error={fieldErrors.address} className="sm:col-span-3">
              <input id="p-address" className="input" value={form.address} onChange={(e) => set('address', e.target.value)}
                placeholder="Street and number (optional)" />
            </Field>
            <Field label="City" htmlFor="p-city" error={fieldErrors.city}>
              <input id="p-city" className="input" value={form.city} onChange={(e) => set('city', e.target.value)}
                placeholder="Lisbon" aria-invalid={fieldErrors.city ? 'true' : undefined} />
            </Field>
            <Field label="Country" htmlFor="p-country" error={fieldErrors.country} className="sm:col-span-2">
              <input id="p-country" className="input" value={form.country} onChange={(e) => set('country', e.target.value)}
                placeholder="Portugal" aria-invalid={fieldErrors.country ? 'true' : undefined} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Bedrooms" htmlFor="p-bed" error={fieldErrors.bedrooms}>
              <input id="p-bed" type="number" min={0} max={30} step={1} className="input" value={form.bedrooms}
                onChange={(e) => set('bedrooms', e.target.value)} aria-invalid={fieldErrors.bedrooms ? 'true' : undefined} />
            </Field>
            <Field label="Bathrooms" htmlFor="p-bath" error={fieldErrors.bathrooms}>
              <input id="p-bath" type="number" min={0} max={20} step={0.5} className="input" value={form.bathrooms}
                onChange={(e) => set('bathrooms', e.target.value)} aria-invalid={fieldErrors.bathrooms ? 'true' : undefined} />
            </Field>
            <Field label="Max guests" htmlFor="p-guests" error={fieldErrors.maxGuests}>
              <input id="p-guests" type="number" min={1} max={60} step={1} className="input" value={form.maxGuests}
                onChange={(e) => set('maxGuests', e.target.value)} aria-invalid={fieldErrors.maxGuests ? 'true' : undefined} />
            </Field>
            <Field label="Nightly rate (€)" htmlFor="p-rate" error={fieldErrors.nightlyRate}>
              <input id="p-rate" type="number" min={1} max={100000} step={1} className="input" value={form.nightlyRate}
                onChange={(e) => set('nightlyRate', e.target.value)} aria-invalid={fieldErrors.nightlyRate ? 'true' : undefined} />
            </Field>
          </div>

          <Field label="Operational notes" htmlFor="p-notes" error={fieldErrors.notes} hint="Access quirks, parking, supplier notes — visible to your team only.">
            <textarea id="p-notes" rows={3} className="input resize-y" value={form.notes}
              onChange={(e) => set('notes', e.target.value)} placeholder="Anything cleaners or technicians should know…" />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? 'property'}?`}
        message="This permanently removes the property along with its bookings, cleaning tasks, maintenance tickets and inventory records. This cannot be undone."
        confirmLabel="Delete property"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
