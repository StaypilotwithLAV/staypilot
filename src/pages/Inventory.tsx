import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type { InventoryCategory, InventoryItem } from '../lib/types';
import { formatCurrency } from '../lib/format';
import { INVENTORY_CATEGORIES } from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Modal,
  PageHeader, Skeleton, StatCard, cn,
} from '../components/ui';
import {
  IconAlertCircle, IconBox, IconEdit, IconMinus, IconPlus, IconSearch, IconTrash, IconTrendUp, IconCheckCircle,
} from '../components/icons';

interface FormState {
  name: string;
  category: InventoryCategory;
  propertyId: string;
  quantity: string;
  unit: string;
  parLevel: string;
  unitCost: string;
  supplier: string;
}

function emptyForm(): FormState {
  return { name: '', category: 'linens', propertyId: '', quantity: '0', unit: 'units', parLevel: '10', unitCost: '0', supplier: '' };
}

function toForm(i: InventoryItem): FormState {
  return {
    name: i.name, category: i.category, propertyId: i.propertyId || '',
    quantity: String(i.quantity), unit: i.unit, parLevel: String(i.parLevel),
    unitCost: String(i.unitCost), supplier: i.supplier || '',
  };
}

const stockTone = (qty: number, par: number): 'rose' | 'amber' | 'green' =>
  qty === 0 ? 'rose' : qty < par ? 'amber' : 'green';

const stockLabel = (qty: number, par: number): string =>
  qty === 0 ? 'Out of stock' : qty < par ? 'Low stock' : 'In stock';

function barColor(qty: number, par: number): string {
  if (qty === 0) return 'bg-rose-500';
  if (qty < par) return 'bg-amber-400';
  return 'bg-teal-500';
}

function TableSkeleton() {
  return (
    <Card className="overflow-hidden">
      <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading inventory">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-9 w-9 rounded-xl" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-2.5 w-1/4" />
            </div>
            <Skeleton className="hidden h-3 w-28 md:block" />
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="hidden h-3 w-16 lg:block" />
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function Inventory() {
  const toast = useToast();
  const { data, loading, error, reload } = useResource(async () => {
    const [items, properties] = await Promise.all([api.inventory.list(), api.properties.list()]);
    return { items, properties };
  });

  const items = data?.items ?? [];
  const properties = data?.properties ?? [];

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | InventoryCategory>('all');
  const [propertyFilter, setPropertyFilter] = useState<'all' | 'shared' | string>('all');
  const [lowOnly, setLowOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<InventoryItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const stats = useMemo(() => ({
    total: items.length,
    out: items.filter((i) => i.quantity === 0).length,
    low: items.filter((i) => i.quantity > 0 && i.quantity < i.parLevel).length,
    value: items.reduce((sum, i) => sum + i.quantity * i.unitCost, 0),
  }), [items]);

  const isLow = (i: InventoryItem) => i.quantity < i.parLevel;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (categoryFilter !== 'all' && i.category !== categoryFilter) return false;
      if (propertyFilter === 'shared' && i.propertyId !== null) return false;
      if (propertyFilter !== 'all' && propertyFilter !== 'shared' && i.propertyId !== propertyFilter) return false;
      if (lowOnly && !(i.quantity < i.parLevel)) return false;
      if (!q) return true;
      return [i.name, i.supplier, i.propertyName, INVENTORY_CATEGORIES[i.category]].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [items, search, categoryFilter, propertyFilter, lowOnly]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (i: InventoryItem) => {
    setEditing(i);
    setForm(toForm(i));
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => { if (!saving) setModalOpen(false); };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((fe) => ({ ...fe, [key]: '' }));
  };

  const payloadFor = (item: InventoryItem, overrides: Partial<{ quantity: number }> = {}) => ({
    name: item.name, category: item.category, propertyId: item.propertyId || '',
    quantity: overrides.quantity ?? item.quantity, unit: item.unit, parLevel: item.parLevel,
    unitCost: item.unitCost, supplier: item.supplier,
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    const payload = {
      name: form.name, category: form.category, propertyId: form.propertyId,
      quantity: Number(form.quantity), unit: form.unit, parLevel: Number(form.parLevel),
      unitCost: Number(form.unitCost), supplier: form.supplier,
    };
    try {
      if (editing) {
        await api.inventory.update(editing.id, payload);
        toast.success(`${form.name.trim()} updated.`);
      } else {
        await api.inventory.create(payload);
        toast.success(`${form.name.trim()} added to inventory.`);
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

  const adjust = async (item: InventoryItem, delta: number) => {
    const next = Math.max(0, item.quantity + delta);
    if (next === item.quantity) return;
    setBusyId(item.id);
    try {
      await api.inventory.update(item.id, payloadFor(item, { quantity: next }));
      toast.success(`${item.name} stock set to ${next} ${item.unit}.`);
      await reload(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.inventory.remove(deleting.id);
      toast.success(`${deleting.name} removed from inventory.`);
      setDeleting(null);
      await reload(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasFilters = search.trim() !== '' || categoryFilter !== 'all' || propertyFilter !== 'all' || lowOnly;
  const clearFilters = () => { setSearch(''); setCategoryFilter('all'); setPropertyFilter('all'); setLowOnly(false); };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Inventory"
        subtitle="Keep linens, toiletries and supplies stocked across every property."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reload()} loading={loading && !!data}>Refresh</Button>
            <Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>Add item</Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Tracked items" value={loading && !data ? '—' : stats.total} hint={`${stats.total === 1 ? 'Item' : 'Items'} in your catalogue`} icon={<IconBox className="h-4.5 w-4.5" />} tone="navy" loading={loading && !data} />
        <StatCard label="Low stock" value={loading && !data ? '—' : stats.low} hint="Below par level" icon={<IconAlertCircle className="h-4.5 w-4.5" />} tone="amber" loading={loading && !data} />
        <StatCard label="Out of stock" value={loading && !data ? '—' : stats.out} hint="Needs restocking now" icon={<IconAlertCircle className="h-4.5 w-4.5" />} tone="rose" loading={loading && !data} />
        <StatCard label="Stock value" value={loading && !data ? '—' : formatCurrency(stats.value, 'EUR', true)} hint="Quantity × unit cost" icon={<IconTrendUp className="h-4.5 w-4.5" />} tone="teal" loading={loading && !data} />
      </div>

      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative w-full sm:w-72">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items or suppliers…" aria-label="Search inventory" className="input pl-10" />
          </div>
          <select className="input sm:w-44" aria-label="Filter by category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as 'all' | InventoryCategory)}>
            <option value="all">All categories</option>
            {Object.entries(INVENTORY_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="input sm:w-48" aria-label="Filter by location" value={propertyFilter} onChange={(e) => setPropertyFilter(e.target.value)}>
            <option value="all">All locations</option>
            <option value="shared">Shared stock only</option>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <button
          type="button"
          onClick={() => setLowOnly((v) => !v)}
          aria-pressed={lowOnly}
          className={cn(
            'inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl px-3.5 text-[13px] font-medium transition-colors xl:self-auto',
            lowOnly ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
          )}
        >
          <IconAlertCircle className="h-4 w-4" />
          Low &amp; out of stock only
        </button>
      </div>

      {loading && !data ? (
        <TableSkeleton />
      ) : error && !data ? (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconBox className="h-6 w-6" />}
            title="Your inventory is empty"
            description="Add the supplies you track — linens, toiletries and cleaning products — to spot shortages before they affect guests."
            action={<Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>Add item</Button>}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconSearch className="h-6 w-6" />}
            title="No items match your filters"
            description="Try a different category, location or search term."
            action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}
          />
        </Card>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500">
            Showing {filtered.length} of {items.length} item{items.length === 1 ? '' : 's'}{hasFilters ? ' (filtered)' : ''}
          </p>

          {/* Desktop table */}
          <Card className="hidden overflow-hidden lg:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="px-5 py-3 font-semibold">Item</th>
                    <th className="px-4 py-3 font-semibold">Location</th>
                    <th className="px-4 py-3 font-semibold">Stock level</th>
                    <th className="px-4 py-3 text-right font-semibold">Unit cost</th>
                    <th className="px-4 py-3 text-right font-semibold">Value</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((i) => {
                    const pct = i.parLevel > 0 ? Math.min(100, Math.round((i.quantity / i.parLevel) * 100)) : 100;
                    const busy = busyId === i.id;
                    return (
                      <tr key={i.id} className="transition-colors hover:bg-slate-50/60">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                              <IconBox className="h-4.5 w-4.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-navy-900">{i.name}</p>
                              <p className="truncate text-xs text-slate-500">
                                {INVENTORY_CATEGORIES[i.category] ?? i.category}{i.supplier ? ` · ${i.supplier}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-[13px] text-slate-600">
                          {i.propertyName ? i.propertyName : <span className="italic text-slate-400">Shared stock</span>}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <IconButton label={`Decrease ${i.name} stock`} disabled={busy || i.quantity === 0} onClick={() => void adjust(i, -1)} className="h-7 w-7 ring-1 ring-slate-200">
                              <IconMinus className="h-3.5 w-3.5" />
                            </IconButton>
                            <div className="w-16 text-center">
                              <p className="text-[13px] font-semibold leading-tight text-navy-900">{i.quantity} <span className="font-normal text-slate-500">{i.unit}</span></p>
                              <p className="text-[11px] text-slate-400">par {i.parLevel}</p>
                            </div>
                            <IconButton label={`Increase ${i.name} stock`} disabled={busy} onClick={() => void adjust(i, 1)} className="h-7 w-7 ring-1 ring-slate-200">
                              <IconPlus className="h-3.5 w-3.5" />
                            </IconButton>
                          </div>
                          <div className="mt-1.5 h-1.5 w-40 overflow-hidden rounded-full bg-slate-100">
                            <div className={cn('h-full rounded-full transition-all', barColor(i.quantity, i.parLevel))} style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right text-[13px] text-slate-600">{formatCurrency(i.unitCost, 'EUR')}</td>
                        <td className="px-4 py-3.5 text-right text-[13px] font-semibold text-navy-900">{formatCurrency(i.quantity * i.unitCost, 'EUR')}</td>
                        <td className="px-4 py-3.5">
                          <Badge tone={stockTone(i.quantity, i.parLevel)} dot>{stockLabel(i.quantity, i.parLevel)}</Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton label={`Edit ${i.name}`} onClick={() => openEdit(i)}>
                              <IconEdit className="h-4 w-4" />
                            </IconButton>
                            <IconButton label={`Delete ${i.name}`} onClick={() => setDeleting(i)} className="hover:bg-rose-50 hover:text-rose-600">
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

          {/* Mobile / tablet cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
            {filtered.map((i) => {
              const pct = i.parLevel > 0 ? Math.min(100, Math.round((i.quantity / i.parLevel) * 100)) : 100;
              const busy = busyId === i.id;
              return (
                <Card key={i.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{i.name}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {INVENTORY_CATEGORIES[i.category] ?? i.category} · {i.propertyName ?? 'Shared stock'}
                      </p>
                    </div>
                    <Badge tone={stockTone(i.quantity, i.parLevel)} dot>{stockLabel(i.quantity, i.parLevel)}</Badge>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <IconButton label={`Decrease ${i.name} stock`} disabled={busy || i.quantity === 0} onClick={() => void adjust(i, -1)} className="h-8 w-8 ring-1 ring-slate-200">
                      <IconMinus className="h-4 w-4" />
                    </IconButton>
                    <div className="flex-1">
                      <div className="flex items-baseline justify-between">
                        <p className="text-[13px] font-semibold text-navy-900">{i.quantity} <span className="font-normal text-slate-500">{i.unit}</span></p>
                        <p className="text-[11px] text-slate-400">par {i.parLevel}</p>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className={cn('h-full rounded-full', barColor(i.quantity, i.parLevel))} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <IconButton label={`Increase ${i.name} stock`} disabled={busy} onClick={() => void adjust(i, 1)} className="h-8 w-8 ring-1 ring-slate-200">
                      <IconPlus className="h-4 w-4" />
                    </IconButton>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                    <p className="text-xs text-slate-500">
                      {formatCurrency(i.unitCost, 'EUR')} / {i.unit} · <span className="font-semibold text-navy-900">{formatCurrency(i.quantity * i.unitCost, 'EUR')}</span>
                    </p>
                    <div className="flex items-center gap-0.5">
                      <IconButton label={`Edit ${i.name}`} onClick={() => openEdit(i)}>
                        <IconEdit className="h-4 w-4" />
                      </IconButton>
                      <IconButton label={`Delete ${i.name}`} onClick={() => setDeleting(i)} className="hover:bg-rose-50 hover:text-rose-600">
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
        title={editing ? `Edit ${editing.name}` : 'Add inventory item'}
        subtitle={editing ? 'Update stock levels, par levels and costs.' : 'Track a supply item for a specific property or your shared stock.'}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
            <Button type="submit" form="inventory-form" loading={saving}>{editing ? 'Save changes' : 'Add item'}</Button>
          </>
        }
      >
        <form id="inventory-form" onSubmit={onSubmit} noValidate className="space-y-5">
          {formError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{formError}</div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Item name" htmlFor="i-name" error={fieldErrors.name}>
              <input id="i-name" className="input" value={form.name} onChange={(e) => set('name', e.target.value)}
                placeholder="e.g. Bath towels (white)" aria-invalid={fieldErrors.name ? 'true' : undefined} />
            </Field>
            <Field label="Category" htmlFor="i-category" error={fieldErrors.category}>
              <select id="i-category" className="input" value={form.category} onChange={(e) => set('category', e.target.value as InventoryCategory)}>
                {Object.entries(INVENTORY_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>

          <Field label="Location" htmlFor="i-property" error={fieldErrors.propertyId} hint="Leave as shared for stock that serves multiple properties, like a central linen store.">
            <select id="i-property" className="input" value={form.propertyId} onChange={(e) => set('propertyId', e.target.value)}>
              <option value="">Shared stock</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Quantity" htmlFor="i-qty" error={fieldErrors.quantity}>
              <input id="i-qty" type="number" min={0} max={100000} className="input" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} aria-invalid={fieldErrors.quantity ? 'true' : undefined} />
            </Field>
            <Field label="Unit" htmlFor="i-unit" error={fieldErrors.unit}>
              <input id="i-unit" className="input" value={form.unit} onChange={(e) => set('unit', e.target.value)} placeholder="sets, rolls…" aria-invalid={fieldErrors.unit ? 'true' : undefined} />
            </Field>
            <Field label="Par level" htmlFor="i-par" error={fieldErrors.parLevel}>
              <input id="i-par" type="number" min={0} max={100000} className="input" value={form.parLevel} onChange={(e) => set('parLevel', e.target.value)} aria-invalid={fieldErrors.parLevel ? 'true' : undefined} />
            </Field>
            <Field label="Unit cost (€)" htmlFor="i-cost" error={fieldErrors.unitCost}>
              <input id="i-cost" type="number" min={0} max={100000} step="0.01" className="input" value={form.unitCost} onChange={(e) => set('unitCost', e.target.value)} aria-invalid={fieldErrors.unitCost ? 'true' : undefined} />
            </Field>
          </div>

          <Field label="Supplier" htmlFor="i-supplier" error={fieldErrors.supplier}>
            <input id="i-supplier" className="input" value={form.supplier} onChange={(e) => set('supplier', e.target.value)}
              placeholder="e.g. Alentejo Linen Co." />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? 'item'}?`}
        message="This removes the item from your inventory list and stock value calculations. This cannot be undone."
        confirmLabel="Delete item"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
