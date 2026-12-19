import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type { CleaningStatus, CleaningTask, CleaningType } from '../lib/types';
import { formatDateTime, formatDateTimeInput, isOverdue, titleCase } from '../lib/format';
import { CLEANING_STATUS, CLEANING_TYPES, cleaningStatusTone } from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Modal,
  PageHeader, Skeleton, cn,
} from '../components/ui';
import {
  IconCheck, IconEdit, IconPlus, IconSearch, IconSparkles, IconTrash, IconClock, IconAlertCircle,
} from '../components/icons';

interface FormState {
  propertyId: string;
  type: CleaningType;
  scheduledFor: string;
  assignee: string;
  status: CleaningStatus;
  notes: string;
}

const COLUMNS: Array<{ key: CleaningStatus; label: string; dot: string; empty: string }> = [
  { key: 'todo', label: 'To do', dot: 'bg-slate-400', empty: 'No tasks queued up.' },
  { key: 'in_progress', label: 'In progress', dot: 'bg-teal-500', empty: 'Nothing being cleaned right now.' },
  { key: 'blocked', label: 'Blocked', dot: 'bg-rose-500', empty: 'No blockers — nice.' },
  { key: 'done', label: 'Done', dot: 'bg-emerald-500', empty: 'Completed tasks will land here.' },
];

function emptyForm(): FormState {
  return { propertyId: '', type: 'turnover', scheduledFor: formatDateTimeInput(new Date(Date.now() + 86400000).toISOString()), assignee: '', status: 'todo', notes: '' };
}

function toForm(t: CleaningTask): FormState {
  return { propertyId: t.propertyId, type: t.type, scheduledFor: formatDateTimeInput(t.scheduledFor), assignee: t.assignee || '', status: t.status, notes: t.notes || '' };
}

function BoardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Loading cleaning board">
      {Array.from({ length: 4 }).map((_, c) => (
        <div key={c} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
          <Skeleton className="mb-3 h-4 w-28" />
          <div className="space-y-3">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="mt-2 h-2.5 w-1/2" />
                <Skeleton className="mt-3 h-2.5 w-2/3" />
                <Skeleton className="mt-3 h-7 w-full rounded-lg" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Cleaning() {
  const toast = useToast();
  const { data, loading, error, reload } = useResource(async () => {
    const [tasks, properties, team] = await Promise.all([api.cleaning.list(), api.properties.list(), api.team.list()]);
    return { tasks, properties, team };
  });

  const tasks = data?.tasks ?? [];
  const properties = data?.properties ?? [];
  const team = data?.team ?? [];

  const [search, setSearch] = useState('');
  const [propertyFilter, setPropertyFilter] = useState<'all' | string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | CleaningType>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | 'unassigned' | string>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CleaningTask | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CleaningTask | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const counts = useMemo(() => ({
    todo: tasks.filter((t) => t.status === 'todo').length,
    in_progress: tasks.filter((t) => t.status === 'in_progress').length,
    blocked: tasks.filter((t) => t.status === 'blocked').length,
    done: tasks.filter((t) => t.status === 'done').length,
    overdue: tasks.filter((t) => t.status !== 'done' && isOverdue(t.scheduledFor)).length,
  }), [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (propertyFilter !== 'all' && t.propertyId !== propertyFilter) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (assigneeFilter === 'unassigned' && t.assignee) return false;
      if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && t.assignee !== assigneeFilter) return false;
      if (!q) return true;
      return [t.propertyName, t.assignee, t.notes, CLEANING_TYPES[t.type]].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [tasks, search, propertyFilter, typeFilter, assigneeFilter]);

  const assigneeNames = useMemo(() => {
    const names = new Set<string>();
    for (const s of team) names.add(s.name);
    for (const t of tasks) if (t.assignee) names.add(t.assignee);
    return Array.from(names).sort();
  }, [team, tasks]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (t: CleaningTask) => {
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
      propertyId: form.propertyId, type: form.type,
      scheduledFor: form.scheduledFor ? new Date(form.scheduledFor).toISOString() : '',
      assignee: form.assignee, status: form.status, notes: form.notes,
    };
    try {
      if (editing) {
        await api.cleaning.update(editing.id, payload);
        toast.success('Cleaning task updated.');
      } else {
        await api.cleaning.create(payload);
        toast.success('Cleaning task created.');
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

  const changeStatus = async (task: CleaningTask, status: CleaningStatus, message: string) => {
    setBusyId(task.id);
    try {
      await api.cleaning.update(task.id, {
        propertyId: task.propertyId, type: task.type, scheduledFor: task.scheduledFor,
        assignee: task.assignee, status, notes: task.notes,
      });
      toast.success(message);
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
      await api.cleaning.remove(deleting.id);
      toast.success('Cleaning task removed.');
      setDeleting(null);
      await reload(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasFilters = search.trim() !== '' || propertyFilter !== 'all' || typeFilter !== 'all' || assigneeFilter !== 'all';
  const clearFilters = () => { setSearch(''); setPropertyFilter('all'); setTypeFilter('all'); setAssigneeFilter('all'); };

  const miniStats = [
    { label: 'To do', value: counts.todo, tone: 'bg-slate-400 text-slate-600' },
    { label: 'In progress', value: counts.in_progress, tone: 'bg-teal-500 text-teal-700' },
    { label: 'Blocked', value: counts.blocked, tone: 'bg-rose-500 text-rose-700' },
    { label: 'Overdue', value: counts.overdue, tone: 'bg-amber-500 text-amber-700' },
    { label: 'Completed', value: counts.done, tone: 'bg-emerald-500 text-emerald-700' },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Cleaning"
        subtitle="Coordinate turnovers, deep cleans and inspections across every property."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reload()} loading={loading && !!data}>Refresh</Button>
            <Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New task</Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {miniStats.map((s) => (
          <Card key={s.label} className="flex items-center gap-3 px-4 py-3.5">
            <span className={cn('h-9 w-1 rounded-full', s.tone.split(' ')[0])} />
            <div>
              <p className="text-[11.5px] font-medium text-slate-500">{s.label}</p>
              <p className="text-xl font-semibold leading-tight text-navy-900">{loading && !data ? '—' : s.value}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-xs">
          <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks or notes…" aria-label="Search cleaning tasks" className="input pl-10" />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select className="input" aria-label="Filter by property" value={propertyFilter} onChange={(e) => setPropertyFilter(e.target.value)}>
            <option value="all">All properties</option>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="input" aria-label="Filter by task type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | CleaningType)}>
            <option value="all">All task types</option>
            {Object.entries(CLEANING_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="input" aria-label="Filter by assignee" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="all">All assignees</option>
            <option value="unassigned">Unassigned</option>
            {assigneeNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>

      {loading && !data ? (
        <BoardSkeleton />
      ) : error && !data ? (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      ) : tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconSparkles className="h-6 w-6" />}
            title="No cleaning tasks yet"
            description="Create your first turnover or deep clean to start moving work through the board."
            action={<Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New task</Button>}
          />
        </Card>
      ) : (
        <>
          {hasFilters && (
            <div className="mb-3 flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>Showing {filtered.length} of {tasks.length} task{tasks.length === 1 ? '' : 's'} (filtered)</span>
              <button type="button" onClick={clearFilters} className="font-semibold text-teal-700 hover:text-teal-800">Clear filters</button>
            </div>
          )}

          {filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={<IconSearch className="h-6 w-6" />}
                title="No tasks match your filters"
                description="Try widening the property, type or assignee filters to see more tasks."
                action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {COLUMNS.map((col) => {
                const colTasks = filtered
                  .filter((t) => t.status === col.key)
                  .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
                return (
                  <section key={col.key} aria-label={`${col.label} column`} className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                    <header className="mb-3 flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span className={cn('h-2 w-2 rounded-full', col.dot)} />
                        <h2 className="text-[13px] font-semibold text-navy-900">{col.label}</h2>
                      </div>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">
                        {colTasks.length}
                      </span>
                    </header>

                    <div className="flex flex-1 flex-col gap-3">
                      {colTasks.length === 0 ? (
                        <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 px-3 py-8 text-center text-xs text-slate-400">
                          {col.empty}
                        </div>
                      ) : colTasks.map((t) => {
                        const overdue = t.status !== 'done' && isOverdue(t.scheduledFor);
                        const busy = busyId === t.id;
                        return (
                          <article
                            key={t.id}
                            className={cn(
                              'rounded-xl border bg-white p-3.5 shadow-card transition-shadow hover:shadow-pop',
                              overdue ? 'border-rose-200' : 'border-slate-200',
                              t.status === 'done' && 'opacity-80',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h3 className={cn('text-[13.5px] font-semibold leading-snug text-navy-900', t.status === 'done' && 'line-through decoration-slate-300')}>
                                {t.propertyName}
                              </h3>
                              <Badge tone="slate">{CLEANING_TYPES[t.type] ?? titleCase(t.type)}</Badge>
                            </div>

                            <p className={cn('mt-2 flex items-center gap-1.5 text-xs', overdue ? 'font-semibold text-rose-600' : 'text-slate-500')}>
                              {overdue ? <IconAlertCircle className="h-3.5 w-3.5" /> : <IconClock className="h-3.5 w-3.5" />}
                              {overdue ? 'Overdue · ' : ''}{formatDateTime(t.scheduledFor)}
                            </p>

                            <div className="mt-2.5 flex items-center gap-2">
                              {t.assignee ? (
                                <>
                                  <Avatar name={t.assignee} className="h-6 w-6 text-[10px]" />
                                  <span className="truncate text-xs font-medium text-slate-600">{t.assignee}</span>
                                </>
                              ) : (
                                <span className="text-xs italic text-slate-400">Unassigned</span>
                              )}
                            </div>

                            {t.notes && <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{t.notes}</p>}

                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              {t.status === 'todo' && (
                                <Button size="sm" className="flex-1" loading={busy} icon={<IconSparkles className="h-3.5 w-3.5" />}
                                  onClick={() => void changeStatus(t, 'in_progress', `Started cleaning at ${t.propertyName}.`)}>
                                  Start
                                </Button>
                              )}
                              {t.status === 'in_progress' && (
                                <>
                                  <Button size="sm" className="flex-1" loading={busy} icon={<IconCheck className="h-3.5 w-3.5" />}
                                    onClick={() => void changeStatus(t, 'done', `Cleaning at ${t.propertyName} marked done.`)}>
                                    Complete
                                  </Button>
                                  <Button size="sm" variant="secondary" disabled={busy}
                                    onClick={() => void changeStatus(t, 'blocked', `Cleaning at ${t.propertyName} marked blocked.`)}>
                                    Block
                                  </Button>
                                </>
                              )}
                              {t.status === 'blocked' && (
                                <Button size="sm" variant="secondary" className="flex-1" loading={busy}
                                  onClick={() => void changeStatus(t, 'todo', `Cleaning at ${t.propertyName} returned to queue.`)}>
                                  Unblock
                                </Button>
                              )}
                              {t.status === 'done' && (
                                <Button size="sm" variant="ghost" className="flex-1" loading={busy}
                                  onClick={() => void changeStatus(t, 'todo', `Cleaning at ${t.propertyName} reopened.`)}>
                                  Reopen
                                </Button>
                              )}
                            </div>

                            <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
                              <Badge tone={cleaningStatusTone(t.status)} dot>{CLEANING_STATUS[t.status]}</Badge>
                              <div className="flex items-center gap-0.5">
                                <IconButton label={`Edit cleaning task at ${t.propertyName}`} onClick={() => openEdit(t)}>
                                  <IconEdit className="h-4 w-4" />
                                </IconButton>
                                <IconButton label={`Delete cleaning task at ${t.propertyName}`} onClick={() => setDeleting(t)} className="hover:bg-rose-50 hover:text-rose-600">
                                  <IconTrash className="h-4 w-4" />
                                </IconButton>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        busy={saving}
        size="lg"
        title={editing ? `Edit cleaning task` : 'New cleaning task'}
        subtitle={editing ? `${editing.propertyName} · ${CLEANING_TYPES[editing.type]}` : 'Schedule a turnover, deep clean or inspection.'}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
            <Button type="submit" form="cleaning-form" loading={saving}>{editing ? 'Save changes' : 'Create task'}</Button>
          </>
        }
      >
        <form id="cleaning-form" onSubmit={onSubmit} noValidate className="space-y-5">
          {formError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{formError}</div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Property" htmlFor="c-property" error={fieldErrors.propertyId}>
              <select id="c-property" className="input" value={form.propertyId} onChange={(e) => set('propertyId', e.target.value)} aria-invalid={fieldErrors.propertyId ? 'true' : undefined}>
                <option value="">Select a property…</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Task type" htmlFor="c-type" error={fieldErrors.type}>
              <select id="c-type" className="input" value={form.type} onChange={(e) => set('type', e.target.value as CleaningType)}>
                {Object.entries(CLEANING_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Scheduled for" htmlFor="c-when" error={fieldErrors.scheduledFor}>
              <input id="c-when" type="datetime-local" className="input" value={form.scheduledFor} onChange={(e) => set('scheduledFor', e.target.value)} aria-invalid={fieldErrors.scheduledFor ? 'true' : undefined} />
            </Field>
            <Field label="Assignee" htmlFor="c-assignee" error={fieldErrors.assignee}>
              <select id="c-assignee" className="input" value={form.assignee} onChange={(e) => set('assignee', e.target.value)}>
                <option value="">Unassigned</option>
                {assigneeNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
          </div>

          <Field label="Status" htmlFor="c-status" error={fieldErrors.status}>
            <select id="c-status" className="input" value={form.status} onChange={(e) => set('status', e.target.value as CleaningStatus)}>
              {Object.entries(CLEANING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>

          <Field label="Instructions" htmlFor="c-notes" error={fieldErrors.notes} hint="Key handover, linen replacement, guest requests — visible to your cleaners.">
            <textarea id="c-notes" rows={3} className="input resize-y" value={form.notes} onChange={(e) => set('notes', e.target.value)}
              placeholder="e.g. Guest departs 11:00, next arrival 16:00 — full linen change and balcony refresh." />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Delete cleaning task?"
        message={`This removes the ${deleting ? CLEANING_TYPES[deleting.type].toLowerCase() : ''} task at ${deleting?.propertyName ?? 'this property'}. This cannot be undone.`}
        confirmLabel="Delete task"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
