import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type { MaintenanceCategory, MaintenanceStatus, MaintenanceTicket, Priority } from '../lib/types';
import { formatCurrency, formatDate, titleCase } from '../lib/format';
import { MAINTENANCE_CATEGORIES, MAINTENANCE_STATUS, PRIORITIES, maintenanceStatusTone, priorityBar, priorityTone } from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Modal,
  PageHeader, Skeleton, cn,
} from '../components/ui';
import {
  IconAlertCircle, IconCheck, IconEdit, IconPlus, IconSearch, IconTrash, IconWrench,
} from '../components/icons';

interface FormState {
  propertyId: string;
  title: string;
  category: MaintenanceCategory;
  priority: Priority;
  status: MaintenanceStatus;
  assignee: string;
  estimatedCost: string;
  notes: string;
}

const STATUS_FILTERS: Array<'all' | MaintenanceStatus> = ['all', 'open', 'scheduled', 'in_progress', 'resolved'];
const STAGES: MaintenanceStatus[] = ['open', 'scheduled', 'in_progress', 'resolved'];

const NEXT_STEP: Record<MaintenanceStatus, { label: string; next: MaintenanceStatus; toast: string } | null> = {
  open: { label: 'Schedule', next: 'scheduled', toast: 'Ticket scheduled.' },
  scheduled: { label: 'Start work', next: 'in_progress', toast: 'Work started on ticket.' },
  in_progress: { label: 'Mark resolved', next: 'resolved', toast: 'Ticket marked as resolved.' },
  resolved: { label: 'Reopen ticket', next: 'open', toast: 'Ticket reopened.' },
};

function emptyForm(): FormState {
  return { propertyId: '', title: '', category: 'plumbing', priority: 'medium', status: 'open', assignee: '', estimatedCost: '0', notes: '' };
}

function toForm(t: MaintenanceTicket): FormState {
  return {
    propertyId: t.propertyId, title: t.title, category: t.category, priority: t.priority,
    status: t.status, assignee: t.assignee || '', estimatedCost: String(t.estimatedCost ?? 0), notes: t.notes || '',
  };
}

function ListSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading maintenance tickets">
      {Array.from({ length: 5 }).map((_, i) => (
        <Card key={i} className="flex items-center gap-4 p-4">
          <Skeleton className="h-12 w-1.5 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-2.5 w-3/5" />
            <Skeleton className="h-1.5 w-full max-w-xs" />
          </div>
          <Skeleton className="hidden h-8 w-28 rounded-lg sm:block" />
        </Card>
      ))}
    </div>
  );
}

export default function Maintenance() {
  const toast = useToast();
  const { data, loading, error, reload } = useResource(async () => {
    const [tickets, properties, team] = await Promise.all([api.maintenance.list(), api.properties.list(), api.team.list()]);
    return { tickets, properties, team };
  });

  const tickets = data?.tickets ?? [];
  const properties = data?.properties ?? [];
  const team = data?.team ?? [];

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MaintenanceStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MaintenanceTicket | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<MaintenanceTicket | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tickets.length };
    for (const t of tickets) c[t.status] = (c[t.status] ?? 0) + 1;
    return c;
  }, [tickets]);

  const openCount = tickets.filter((t) => t.status !== 'resolved').length;
  const highPriority = tickets.filter((t) => t.status !== 'resolved' && (t.priority === 'urgent' || t.priority === 'high')).length;
  const activeCount = tickets.filter((t) => t.status === 'scheduled' || t.status === 'in_progress').length;
  const resolvedCount = counts.resolved ?? 0;

  const assigneeNames = useMemo(() => {
    const names = new Set<string>();
    for (const s of team) names.add(s.name);
    for (const t of tickets) if (t.assignee) names.add(t.assignee);
    return Array.from(names).sort();
  }, [team, tickets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (!q) return true;
      return [t.title, t.propertyName, t.assignee, t.notes, MAINTENANCE_CATEGORIES[t.category]].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [tickets, search, statusFilter, priorityFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (t: MaintenanceTicket) => {
    setEditing(t);
    setForm(toForm(t));
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => { if (!saving) setModalOpen(false); };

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
      propertyId: form.propertyId, title: form.title, category: form.category, priority: form.priority,
      status: form.status, assignee: form.assignee, estimatedCost: Number(form.estimatedCost || 0), notes: form.notes,
    };
    try {
      if (editing) {
        await api.maintenance.update(editing.id, payload);
        toast.success('Maintenance ticket updated.');
      } else {
        await api.maintenance.create(payload);
        toast.success('Maintenance ticket raised.');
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

  const advance = async (ticket: MaintenanceTicket) => {
    const step = NEXT_STEP[ticket.status];
    if (!step) return;
    setBusyId(ticket.id);
    try {
      await api.maintenance.update(ticket.id, {
        propertyId: ticket.propertyId, title: ticket.title, category: ticket.category, priority: ticket.priority,
        status: step.next, assignee: ticket.assignee, estimatedCost: ticket.estimatedCost, notes: ticket.notes,
      });
      toast.success(step.toast);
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
      await api.maintenance.remove(deleting.id);
      toast.success('Maintenance ticket removed.');
      setDeleting(null);
      await reload(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasFilters = search.trim() !== '' || statusFilter !== 'all' || priorityFilter !== 'all';
  const clearFilters = () => { setSearch(''); setStatusFilter('all'); setPriorityFilter('all'); };

  const summary = [
    { label: 'Open tickets', value: openCount, icon: <IconWrench className="h-4.5 w-4.5" />, tone: 'amber' as const, hint: 'Not yet resolved' },
    { label: 'High priority', value: highPriority, icon: <IconAlertCircle className="h-4.5 w-4.5" />, tone: 'rose' as const, hint: 'High or urgent' },
    { label: 'Active work', value: activeCount, icon: <IconCheck className="h-4.5 w-4.5" />, tone: 'teal' as const, hint: 'Scheduled or in progress' },
    { label: 'Resolved', value: resolvedCount, icon: <IconCheck className="h-4.5 w-4.5" />, tone: 'green' as const, hint: 'Completed tickets' },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Maintenance"
        subtitle="Track repairs, preventive work and urgent issues from report to resolution."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reload()} loading={loading && !!data}>Refresh</Button>
            <Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New ticket</Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {summary.map((s) => (
          <Card key={s.label} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[13px] font-medium text-slate-500">{s.label}</p>
              <div className={cn(
                'flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset',
                s.tone === 'amber' && 'bg-amber-50 text-amber-700 ring-amber-600/20',
                s.tone === 'rose' && 'bg-rose-50 text-rose-700 ring-rose-600/15',
                s.tone === 'teal' && 'bg-teal-50 text-teal-700 ring-teal-600/15',
                s.tone === 'green' && 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
              )}>
                {s.icon}
              </div>
            </div>
            {loading && !data ? <Skeleton className="mt-3 h-8 w-16" /> : (
              <p className="mt-2 text-[28px] font-semibold leading-none tracking-tight text-navy-900">{s.value}</p>
            )}
            <p className="mt-2 text-xs text-slate-500">{s.hint}</p>
          </Card>
        ))}
      </div>

      <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative w-full sm:w-72">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tickets or properties…" aria-label="Search maintenance tickets" className="input pl-10" />
          </div>
          <select className="input sm:w-44" aria-label="Filter by priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as 'all' | Priority)}>
            <option value="all">All priorities</option>
            {Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by ticket status">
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
              {key === 'all' ? 'All' : MAINTENANCE_STATUS[key]}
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
        <ListSkeleton />
      ) : error && !data ? (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      ) : tickets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconWrench className="h-6 w-6" />}
            title="No maintenance tickets yet"
            description="Raise the first ticket when something needs fixing — StayPilot will surface urgent items on the dashboard."
            action={<Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New ticket</Button>}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconSearch className="h-6 w-6" />}
            title="No tickets match your filters"
            description="Adjust the status, priority or search to see more maintenance work."
            action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}
          />
        </Card>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500">
            Showing {filtered.length} of {tickets.length} ticket{tickets.length === 1 ? '' : 's'}{hasFilters ? ' (filtered)' : ''} · ordered by priority
          </p>

          <div className="space-y-3">
            {filtered.map((t) => {
              const stageIndex = STAGES.indexOf(t.status);
              const step = NEXT_STEP[t.status];
              const busy = busyId === t.id;
              return (
                <Card key={t.id} className="overflow-hidden">
                  <div className="flex">
                    <div className={cn('w-1.5 shrink-0', priorityBar(t.priority))} aria-hidden="true" />
                    <div className="flex flex-1 flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className={cn(
                            'text-[15px] font-semibold text-navy-900',
                            t.status === 'resolved' && 'text-slate-500 line-through decoration-slate-300',
                          )}>
                            {t.title}
                          </h3>
                          <Badge tone={priorityTone(t.priority)} dot>{PRIORITIES[t.priority]} priority</Badge>
                          <Badge tone={maintenanceStatusTone(t.status)} dot>{MAINTENANCE_STATUS[t.status]}</Badge>
                          <Badge tone="slate">{MAINTENANCE_CATEGORIES[t.category] ?? titleCase(t.category)}</Badge>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                          <span className="font-medium text-slate-600">{t.propertyName}</span>
                          <span>Reported {formatDate(t.reportedAt)}</span>
                          <span>Est. cost {formatCurrency(t.estimatedCost ?? 0, 'EUR')}</span>
                          {t.assignee ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Avatar name={t.assignee} className="h-5 w-5 text-[9px]" />
                              {t.assignee}
                            </span>
                          ) : (
                            <span className="italic text-slate-400">Unassigned</span>
                          )}
                        </div>

                        {t.notes && <p className="mt-2.5 text-[13px] leading-relaxed text-slate-600">{t.notes}</p>}

                        <div className="mt-3.5 flex max-w-md items-center gap-1.5" aria-label={`Progress: ${MAINTENANCE_STATUS[t.status]}`}>
                          {STAGES.map((stage, i) => (
                            <div key={stage} className="flex-1">
                              <div className={cn(
                                'h-1.5 rounded-full transition-colors',
                                i < stageIndex ? 'bg-teal-500'
                                  : i === stageIndex ? (t.status === 'resolved' ? 'bg-emerald-500' : 'bg-teal-400')
                                    : 'bg-slate-200',
                              )} />
                              <p className={cn(
                                'mt-1 hidden text-[10.5px] font-medium sm:block',
                                i <= stageIndex ? 'text-slate-600' : 'text-slate-400',
                              )}>
                                {MAINTENANCE_STATUS[stage]}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                        {step && (
                          <Button
                            size="sm"
                            variant={t.status === 'resolved' ? 'ghost' : t.status === 'in_progress' ? 'primary' : 'secondary'}
                            loading={busy}
                            onClick={() => void advance(t)}
                            className="whitespace-nowrap"
                          >
                            {step.label}
                          </Button>
                        )}
                        <div className="flex items-center gap-0.5">
                          <IconButton label={`Edit ticket: ${t.title}`} onClick={() => openEdit(t)}>
                            <IconEdit className="h-4 w-4" />
                          </IconButton>
                          <IconButton label={`Delete ticket: ${t.title}`} onClick={() => setDeleting(t)} className="hover:bg-rose-50 hover:text-rose-600">
                            <IconTrash className="h-4 w-4" />
                          </IconButton>
                        </div>
                      </div>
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
        title={editing ? 'Edit maintenance ticket' : 'New maintenance ticket'}
        subtitle={editing ? `${editing.propertyName} · reported ${formatDate(editing.reportedAt)}` : 'Report an issue so it can be scheduled and tracked.'}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
            <Button type="submit" form="maintenance-form" loading={saving}>{editing ? 'Save changes' : 'Raise ticket'}</Button>
          </>
        }
      >
        <form id="maintenance-form" onSubmit={onSubmit} noValidate className="space-y-5">
          {formError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{formError}</div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Property" htmlFor="m-property" error={fieldErrors.propertyId}>
              <select id="m-property" className="input" value={form.propertyId} onChange={(e) => set('propertyId', e.target.value)} aria-invalid={fieldErrors.propertyId ? 'true' : undefined}>
                <option value="">Select a property…</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Category" htmlFor="m-category" error={fieldErrors.category}>
              <select id="m-category" className="input" value={form.category} onChange={(e) => set('category', e.target.value as MaintenanceCategory)}>
                {Object.entries(MAINTENANCE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>

          <Field label="Issue title" htmlFor="m-title" error={fieldErrors.title}>
            <input id="m-title" className="input" value={form.title} onChange={(e) => set('title', e.target.value)}
              placeholder="e.g. Kitchen tap dripping under the sink" aria-invalid={fieldErrors.title ? 'true' : undefined} />
          </Field>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Priority" htmlFor="m-priority" error={fieldErrors.priority}>
              <select id="m-priority" className="input" value={form.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
                {Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Status" htmlFor="m-status" error={fieldErrors.status}>
              <select id="m-status" className="input" value={form.status} onChange={(e) => set('status', e.target.value as MaintenanceStatus)}>
                {Object.entries(MAINTENANCE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Assignee" htmlFor="m-assignee" error={fieldErrors.assignee}>
              <select id="m-assignee" className="input" value={form.assignee} onChange={(e) => set('assignee', e.target.value)}>
                <option value="">Unassigned</option>
                {assigneeNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
            <Field label="Est. cost (€)" htmlFor="m-cost" error={fieldErrors.estimatedCost}>
              <input id="m-cost" type="number" min={0} max={100000} className="input" value={form.estimatedCost} onChange={(e) => set('estimatedCost', e.target.value)} />
            </Field>
          </div>

          <Field label="Details" htmlFor="m-notes" error={fieldErrors.notes} hint="Access notes, spare parts needed, supplier details or guest impact.">
            <textarea id="m-notes" rows={3} className="input resize-y" value={form.notes} onChange={(e) => set('notes', e.target.value)}
              placeholder="e.g. Guest reported slow drain in master bathroom. Plumber available Thursday morning." />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Delete maintenance ticket?"
        message={`This removes "${deleting?.title ?? ''}" at ${deleting?.propertyName ?? 'this property'} from your operations history. This cannot be undone.`}
        confirmLabel="Delete ticket"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
