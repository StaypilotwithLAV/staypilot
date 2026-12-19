import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type {
  CleaningStatus, CleaningTask, CleaningType, CleanReadiness, CleanTeam,
} from '../lib/types';
import { formatDateTime, formatDateTimeInput, formatTime, isOverdue } from '../lib/format';
import {
  CLEANING_STATUS, CLEANING_TYPES, CLEAN_READINESS, cleaningStatusTone, readinessTone,
} from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Modal,
  PageHeader, Skeleton, cn,
} from '../components/ui';
import {
  IconAlert, IconCheck, IconCheckCircle, IconClock, IconEdit, IconPlus, IconSearch, IconSparkles, IconTrash, IconUsers,
} from '../components/icons';
import CleanDetailModal from '../components/CleanDetailModal';

interface FormState {
  propertyId: string;
  type: CleaningType;
  scheduledFor: string;
  assignee: string;
  teamId: string;
  status: CleaningStatus;
  notes: string;
}

interface TeamFormState {
  name: string;
  lead: string;
  members: string;
}

const COLUMNS: Array<{ key: CleaningStatus; label: string; dot: string; empty: string }> = [
  { key: 'todo', label: 'To do', dot: 'bg-slate-400', empty: 'No tasks queued up.' },
  { key: 'in_progress', label: 'In progress', dot: 'bg-teal-500', empty: 'Nothing being cleaned right now.' },
  { key: 'blocked', label: 'Blocked', dot: 'bg-rose-500', empty: 'No blockers — nice.' },
  { key: 'done', label: 'Done', dot: 'bg-emerald-500', empty: 'Completed tasks will land here.' },
];

function emptyForm(): FormState {
  return {
    propertyId: '', type: 'turnover', scheduledFor: formatDateTimeInput(new Date(Date.now() + 86400000).toISOString()),
    assignee: '', teamId: '', status: 'todo', notes: '',
  };
}

function toForm(t: CleaningTask): FormState {
  return {
    propertyId: t.propertyId, type: t.type, scheduledFor: formatDateTimeInput(t.scheduledFor),
    assignee: t.assignee || '', teamId: t.teamId || '', status: t.status, notes: t.notes || '',
  };
}

function emptyTeamForm(): TeamFormState {
  return { name: '', lead: '', members: '' };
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
    const [tasks, properties, staff, teams] = await Promise.all([
      api.cleaning.list(), api.properties.list(), api.team.list(), api.cleanTeams.list(),
    ]);
    return { tasks, properties, staff, teams };
  });

  const tasks = data?.tasks ?? [];
  const properties = data?.properties ?? [];
  const staff = data?.staff ?? [];
  const teams = data?.teams ?? [];

  const [search, setSearch] = useState('');
  const [propertyFilter, setPropertyFilter] = useState<'all' | string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | CleaningType>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | 'unassigned' | string>('all');
  const [readinessFilter, setReadinessFilter] = useState<'all' | CleanReadiness>('all');

  const [detailId, setDetailId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CleaningTask | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CleaningTask | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [teamForm, setTeamForm] = useState<TeamFormState>(emptyTeamForm());
  const [teamErrors, setTeamErrors] = useState<Record<string, string>>({});
  const [teamError, setTeamError] = useState<string | null>(null);
  const [teamSaving, setTeamSaving] = useState(false);

  const isTaskOverdue = (t: CleaningTask) =>
    t.status !== 'done' && (t.overdue ?? isOverdue(t.dueAt || t.scheduledFor));

  const counts = useMemo(() => ({
    todo: tasks.filter((t) => t.status === 'todo').length,
    in_progress: tasks.filter((t) => t.status === 'in_progress').length,
    blocked: tasks.filter((t) => t.status === 'blocked').length,
    done: tasks.filter((t) => t.status === 'done').length,
    overdue: tasks.filter((t) => t.status !== 'done' && (t.overdue ?? isOverdue(t.dueAt || t.scheduledFor))).length,
  }), [tasks]);

  const readinessStats = useMemo(() => {
    let notReady = 0;
    let awaiting = 0;
    let guestReady = 0;
    let atRisk = 0;
    for (const p of properties) {
      const r = p.readiness;
      if (!r) continue;
      if (r.readiness === 'not_ready') notReady += 1;
      else if (r.readiness === 'awaiting_inspection') awaiting += 1;
      else if (r.readiness === 'guest_ready') guestReady += 1;
      if (r.atRisk) atRisk += 1;
    }
    return { notReady, awaiting, guestReady, atRisk };
  }, [properties]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (propertyFilter !== 'all' && t.propertyId !== propertyFilter) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (readinessFilter !== 'all' && (t.clean?.readiness ?? 'not_ready') !== readinessFilter) return false;
      if (assigneeFilter === 'unassigned' && (t.assignee || t.teamId)) return false;
      if (assigneeFilter.startsWith('team:') && t.teamId !== assigneeFilter.slice(5)) return false;
      if (assigneeFilter.startsWith('person:') && t.assignee !== assigneeFilter.slice(7)) return false;
      if (!q) return true;
      return [
        t.propertyName, t.assignee, t.teamName, t.notes, CLEANING_TYPES[t.type],
        CLEAN_READINESS[t.clean?.readiness ?? 'not_ready'],
      ].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [tasks, search, propertyFilter, typeFilter, assigneeFilter, readinessFilter]);

  const assigneeNames = useMemo(() => {
    const names = new Set<string>();
    for (const s of staff) names.add(s.name);
    for (const t of tasks) if (t.assignee) names.add(t.assignee);
    return Array.from(names).sort();
  }, [staff, tasks]);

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

  const onSelectTeam = (teamId: string) => {
    setForm((f) => ({ ...f, teamId, assignee: teamId ? '' : f.assignee }));
    setFieldErrors((fe) => ({ ...fe, teamId: '', assignee: '' }));
  };

  const onSelectAssignee = (assignee: string) => {
    setForm((f) => ({ ...f, assignee, teamId: '' }));
    setFieldErrors((fe) => ({ ...fe, teamId: '', assignee: '' }));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    const payload: Record<string, unknown> = {
      propertyId: form.propertyId, type: form.type,
      scheduledFor: form.scheduledFor ? new Date(form.scheduledFor).toISOString() : '',
      assignee: form.teamId ? '' : form.assignee,
      teamId: form.teamId || null,
      status: form.status, notes: form.notes,
    };
    if (editing?.bookingId) payload.bookingId = editing.bookingId;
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

  const openTeamModal = () => {
    setTeamForm(emptyTeamForm());
    setTeamErrors({});
    setTeamError(null);
    setTeamModalOpen(true);
  };

  const onSubmitTeam = async (e: FormEvent) => {
    e.preventDefault();
    setTeamSaving(true);
    setTeamError(null);
    setTeamErrors({});
    try {
      const created: CleanTeam = await api.cleanTeams.create({
        name: teamForm.name.trim(), lead: teamForm.lead.trim(), members: teamForm.members.trim(),
      });
      toast.success(`Cleaning team "${created.name}" created.`);
      setTeamModalOpen(false);
      await reload(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setTeamErrors(err.fields);
      setTeamError(errorMessage(err));
    } finally {
      setTeamSaving(false);
    }
  };

  const changeStatus = async (task: CleaningTask, status: CleaningStatus, message: string) => {
    setBusyId(task.id);
    try {
      await api.cleaning.update(task.id, { status });
      toast.success(message);
      await reload(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields?.status) toast.error(err.fields.status);
      else toast.error(errorMessage(err));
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

  const hasFilters = search.trim() !== '' || propertyFilter !== 'all' || typeFilter !== 'all'
    || assigneeFilter !== 'all' || readinessFilter !== 'all';
  const clearFilters = () => {
    setSearch(''); setPropertyFilter('all'); setTypeFilter('all');
    setAssigneeFilter('all'); setReadinessFilter('all');
  };

  const statCards = [
    { label: 'Overdue tasks', value: counts.overdue, tone: 'bg-rose-500', warn: counts.overdue > 0 },
    { label: 'Properties not ready', value: readinessStats.notReady, tone: 'bg-amber-500' },
    { label: 'Awaiting inspection', value: readinessStats.awaiting, tone: 'bg-violet-500' },
    { label: 'Guest ready', value: readinessStats.guestReady, tone: 'bg-emerald-500' },
    { label: 'At-risk properties', value: readinessStats.atRisk, tone: 'bg-rose-500', warn: readinessStats.atRisk > 0 },
  ];

  const sortedProperties = useMemo(() => {
    const rank: Record<string, number> = { not_ready: 0, awaiting_inspection: 1, guest_ready: 2 };
    return [...properties].sort((a, b) => {
      const ar = a.readiness;
      const br = b.readiness;
      if (!ar && !br) return a.name.localeCompare(b.name);
      if (!ar) return 1;
      if (!br) return -1;
      if (ar.atRisk !== br.atRisk) return ar.atRisk ? -1 : 1;
      const diff = (rank[ar.readiness] ?? 0) - (rank[br.readiness] ?? 0);
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
  }, [properties]);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="StayPilot Clean™"
        subtitle="Turnover checklists, photo evidence, quality inspections and guest-ready property status."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reload()} loading={loading && !!data}>Refresh</Button>
            <Button variant="secondary" icon={<IconUsers className="h-4 w-4" />} onClick={openTeamModal}>New team</Button>
            <Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New task</Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {statCards.map((s) => (
          <Card key={s.label} className={cn('flex items-center gap-3 px-4 py-3.5', s.warn && 'border-rose-200 bg-rose-50/40')}>
            <span className={cn('h-9 w-1 rounded-full', s.tone)} />
            <div>
              <p className="text-[11.5px] font-medium text-slate-500">{s.label}</p>
              <p className={cn('text-xl font-semibold leading-tight', s.warn ? 'text-rose-700' : 'text-navy-900')}>
                {loading && !data ? '—' : s.value}
              </p>
            </div>
          </Card>
        ))}
      </div>

      {/* Property readiness panel */}
      <Card className="mb-6">
        <CardHeader
          title="Property readiness"
          subtitle="Not ready → Awaiting inspection → Guest ready, with arrivals at risk flagged"
          icon={<IconSparkles className="h-4.5 w-4.5" />}
        />
        {loading && !data ? (
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-slate-200 p-4">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="mt-3 h-3 w-2/3" />
                <Skeleton className="mt-3 h-2 w-full" />
              </div>
            ))}
          </div>
        ) : sortedProperties.length === 0 ? (
          <EmptyState
            icon={<IconSparkles className="h-6 w-6" />}
            title="No properties yet"
            description="Add a property to start tracking its cleaning readiness."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {sortedProperties.map((p) => {
              const r = p.readiness;
              const readiness = r?.readiness ?? 'guest_ready';
              return (
                <div
                  key={p.id}
                  className={cn(
                    'rounded-xl border p-4',
                    r?.atRisk ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-white',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-navy-900">{p.name}</p>
                    <Badge tone={readinessTone(readiness)} dot>{CLEAN_READINESS[readiness]}</Badge>
                  </div>

                  {r?.atRisk && (
                    <p className="mt-2 inline-flex items-start gap-1.5 rounded-lg bg-rose-100/70 px-2 py-1 text-[11px] font-semibold text-rose-700">
                      <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      May not be ready for an incoming guest
                    </p>
                  )}

                  <p className="mt-2 text-xs text-slate-500">
                    {r?.nextCheckInAt
                      ? `Next arrival: ${r.nextGuest || 'Guest'} · ${formatDateTime(r.nextCheckInAt)}`
                      : 'No upcoming arrivals'}
                  </p>

                  {r && r.openTurnovers > 0 ? (
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {r.openTurnovers} open turnover{r.openTurnovers === 1 ? '' : 's'}
                          {r.overdueTurnovers > 0 ? ` · ${r.overdueTurnovers} overdue` : ''}
                        </span>
                        <span className="font-semibold text-navy-900">{r.activeProgress?.pct ?? 0}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn('h-full rounded-full', r.activeProgress?.pct === 100 ? 'bg-violet-500' : 'bg-teal-500')}
                          style={{ width: `${r.activeProgress?.pct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] text-slate-400">No open turnovers.</p>
                  )}

                  {r?.activeTaskId && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-3 w-full"
                      onClick={() => setDetailId(r.activeTaskId)}
                    >
                      {r.readiness === 'guest_ready' ? 'View task' : r.readiness === 'awaiting_inspection' ? 'Open inspection' : 'Open checklist'}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="relative w-full xl:max-w-xs">
          <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks, teams or notes…" aria-label="Search cleaning tasks"
            className="input pl-10"
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <select className="input" aria-label="Filter by property" value={propertyFilter} onChange={(e) => setPropertyFilter(e.target.value)}>
            <option value="all">All properties</option>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="input" aria-label="Filter by task type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | CleaningType)}>
            <option value="all">All task types</option>
            {Object.entries(CLEANING_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="input" aria-label="Filter by readiness" value={readinessFilter} onChange={(e) => setReadinessFilter(e.target.value as 'all' | CleanReadiness)}>
            <option value="all">All readiness</option>
            {Object.entries(CLEAN_READINESS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="input" aria-label="Filter by cleaner or team" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="all">All cleaners &amp; teams</option>
            <option value="unassigned">Unassigned</option>
            {teams.length > 0 && (
              <optgroup label="Cleaning teams">
                {teams.map((t) => <option key={t.id} value={`team:${t.id}`}>{t.name}</option>)}
              </optgroup>
            )}
            <optgroup label="Individual cleaners">
              {assigneeNames.map((n) => <option key={n} value={`person:${n}`}>{n}</option>)}
            </optgroup>
          </select>
        </div>
      </div>

      {error && !data && (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      )}

      {loading && !data && <BoardSkeleton />}

      {data && (
        filtered.length === 0 && tasks.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconSparkles className="h-6 w-6" />}
              title="No cleaning tasks yet"
              description="Turnover cleaning tasks are generated automatically at every guest checkout, and you can also add ad-hoc deep cleans and inspections."
              action={<Button icon={<IconPlus className="h-4 w-4" />} onClick={openCreate}>New task</Button>}
            />
          </Card>
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconSearch className="h-6 w-6" />}
              title="No tasks match these filters"
              description="Try a different property, readiness state or cleaner — or clear the filters to see everything."
              action={hasFilters ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : undefined}
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((col) => {
              const colTasks = filtered.filter((t) => t.status === col.key);
              return (
                <section key={col.key} aria-label={`${col.label} cleaning tasks`} className="min-w-0">
                  <div className="mb-2.5 flex items-center justify-between px-1">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                      <span className={cn('h-2 w-2 rounded-full', col.dot)} />
                      {col.label}
                    </h2>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                      {colTasks.length}
                    </span>
                  </div>

                  {colTasks.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-5 text-center text-xs text-slate-400">
                      {col.empty}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {colTasks.map((t) => {
                        const busy = busyId === t.id;
                        const overdue = isTaskOverdue(t);
                        const readiness = t.clean?.readiness ?? 'not_ready';
                        const progress = t.clean?.progress;
                        const pct = progress?.pct ?? 0;
                        return (
                          <article key={t.id} className={cn('card p-3.5', overdue && 'border-rose-200')}>
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setDetailId(t.id)}
                                className="min-w-0 text-left text-sm font-semibold text-navy-900 hover:text-teal-700"
                              >
                                <span className="line-clamp-1">{t.propertyName}</span>
                              </button>
                              <Badge tone={readinessTone(readiness)} dot>{CLEAN_READINESS[readiness]}</Badge>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              <span className="font-medium">{CLEANING_TYPES[t.type]}</span>
                              {t.bookingId && <span>· Checkout turnover</span>}
                            </div>

                            <div className="mt-2 space-y-1 text-xs">
                              {t.clean?.checkoutAt && t.clean?.nextCheckInAt ? (
                                <p className="flex items-center gap-1.5 font-medium text-slate-700">
                                  <IconClock className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                                  Out {formatTime(t.clean.checkoutAt)} → In {formatTime(t.clean.nextCheckInAt)}
                                </p>
                              ) : (
                                <p className="flex items-center gap-1.5 text-slate-500">
                                  <IconClock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  {formatDateTime(t.scheduledFor)}
                                </p>
                              )}
                              <p className={cn('text-[11px]', overdue ? 'font-semibold text-rose-600' : 'text-slate-500')}>
                                {overdue ? 'Overdue · ' : 'Due '}{formatDateTime(t.dueAt || t.scheduledFor)}
                              </p>
                            </div>

                            <div className="mt-2.5 flex items-center gap-2">
                              {t.teamName ? (
                                <>
                                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                                    <IconUsers className="h-3.5 w-3.5" />
                                  </span>
                                  <span className="truncate text-xs font-medium text-slate-600">
                                    {t.teamName}
                                    {t.teamMembers && t.teamMembers.length > 0 && (
                                      <span className="font-normal text-slate-400"> · {t.teamMembers.length} members</span>
                                    )}
                                  </span>
                                </>
                              ) : t.assignee ? (
                                <>
                                  <Avatar name={t.assignee} className="h-6 w-6 text-[10px]" />
                                  <span className="truncate text-xs font-medium text-slate-600">{t.assignee}</span>
                                </>
                              ) : (
                                <span className="text-xs italic text-slate-400">Unassigned</span>
                              )}
                            </div>

                            {progress && (
                              <div className="mt-3">
                                <div className="flex items-center justify-between text-[11px] text-slate-500">
                                  <span>{progress.done}/{progress.total} items</span>
                                  <span className="font-semibold text-navy-900">{pct}%</span>
                                </div>
                                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={cn('h-full rounded-full transition-all', pct === 100 ? 'bg-violet-500' : 'bg-teal-500')}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {t.notes && <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{t.notes}</p>}

                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <Button
                                size="sm"
                                variant={readiness === 'awaiting_inspection' ? 'primary' : 'secondary'}
                                className="min-w-[7rem] flex-1"
                                onClick={() => setDetailId(t.id)}
                                icon={readiness === 'guest_ready'
                                  ? <IconCheckCircle className="h-3.5 w-3.5" />
                                  : <IconSparkles className="h-3.5 w-3.5" />}
                              >
                                {readiness === 'guest_ready' ? 'View sign-off' : readiness === 'awaiting_inspection' ? 'Inspect' : 'Open checklist'}
                              </Button>
                              {t.status === 'todo' && (
                                <Button
                                  size="sm" variant="ghost" loading={busy}
                                  icon={<IconCheck className="h-3.5 w-3.5" />}
                                  onClick={() => void changeStatus(t, 'in_progress', `Started cleaning at ${t.propertyName}.`)}
                                >
                                  Start
                                </Button>
                              )}
                              {t.status === 'blocked' && (
                                <Button
                                  size="sm" variant="ghost" disabled={busy}
                                  onClick={() => void changeStatus(t, 'todo', `Cleaning at ${t.propertyName} returned to queue.`)}
                                >
                                  Unblock
                                </Button>
                              )}
                              {t.status === 'done' && (
                                <Button
                                  size="sm" variant="ghost" loading={busy}
                                  onClick={() => void changeStatus(t, 'todo', `Cleaning at ${t.propertyName} reopened.`)}
                                >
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
                                <IconButton
                                  label={`Delete cleaning task at ${t.propertyName}`}
                                  onClick={() => setDeleting(t)}
                                  className="hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <IconTrash className="h-4 w-4" />
                                </IconButton>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )
      )}

      <CleanDetailModal
        taskId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={() => void reload(true)}
      />

      <Modal
        open={modalOpen}
        onClose={closeModal}
        busy={saving}
        size="lg"
        title={editing ? 'Edit cleaning task' : 'New cleaning task'}
        subtitle={editing ? `${editing.propertyName} · ${CLEANING_TYPES[editing.type]}` : 'Schedule a turnover, deep clean, mid-stay or inspection.'}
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
            <Field label="Status" htmlFor="c-status" error={fieldErrors.status}>
              <select id="c-status" className="input" value={form.status} onChange={(e) => set('status', e.target.value as CleaningStatus)}>
                {Object.entries(CLEANING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field
              label="Cleaning team"
              htmlFor="c-team"
              error={fieldErrors.teamId}
              hint="Assign either a cleaning team or an individual cleaner."
            >
              <select
                id="c-team"
                className="input"
                value={form.teamId}
                onChange={(e) => onSelectTeam(e.target.value)}
                aria-invalid={fieldErrors.teamId ? 'true' : undefined}
              >
                <option value="">No team</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>{tm.name} — {tm.members.length} members</option>
                ))}
              </select>
            </Field>
            <Field
              label="Individual cleaner"
              htmlFor="c-assignee"
              error={fieldErrors.assignee}
              hint={form.teamId ? 'Clear the team above to assign one person.' : 'Pick a single cleaner instead of a team.'}
            >
              <select
                id="c-assignee"
                className="input"
                value={form.assignee}
                disabled={!!form.teamId}
                onChange={(e) => onSelectAssignee(e.target.value)}
              >
                <option value="">Unassigned</option>
                {assigneeNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
          </div>

          {form.teamId && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-3.5 py-3 text-xs text-teal-800">
              <p className="font-semibold">
                {teams.find((tm) => tm.id === form.teamId)?.name}
              </p>
              <p className="mt-0.5 text-teal-700">
                Lead: {teams.find((tm) => tm.id === form.teamId)?.lead} · Members: {(teams.find((tm) => tm.id === form.teamId)?.members ?? []).join(', ')}
              </p>
            </div>
          )}

          <Field
            label="Instructions"
            htmlFor="c-notes"
            error={fieldErrors.notes}
            hint="Key handover, linen replacement, guest requests — visible to your cleaners."
          >
            <textarea
              id="c-notes" rows={3} className="input resize-y" value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="e.g. Guest departs 10:00, next arrival 15:00 — full linen change and balcony refresh."
            />
          </Field>
        </form>
      </Modal>

      <Modal
        open={teamModalOpen}
        onClose={() => { if (!teamSaving) setTeamModalOpen(false); }}
        busy={teamSaving}
        title="New cleaning team"
        subtitle="Group cleaners so a whole crew can be assigned to a turnover."
        footer={
          <>
            <Button variant="secondary" onClick={() => setTeamModalOpen(false)} disabled={teamSaving}>Cancel</Button>
            <Button type="submit" form="team-form" loading={teamSaving} icon={<IconUsers className="h-4 w-4" />}>Create team</Button>
          </>
        }
      >
        <form id="team-form" onSubmit={onSubmitTeam} noValidate className="space-y-4">
          {teamError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{teamError}</div>
          )}
          <Field label="Team name" htmlFor="t-name" error={teamErrors.name}>
            <input
              id="t-name" type="text" className="input" value={teamForm.name} maxLength={60}
              onChange={(e) => { setTeamForm((f) => ({ ...f, name: e.target.value })); setTeamErrors((fe) => ({ ...fe, name: '' })); }}
              placeholder="e.g. Turnover Team C"
            />
          </Field>
          <Field label="Team lead" htmlFor="t-lead" error={teamErrors.lead}>
            <input
              id="t-lead" type="text" className="input" value={teamForm.lead} maxLength={80}
              onChange={(e) => { setTeamForm((f) => ({ ...f, lead: e.target.value })); setTeamErrors((fe) => ({ ...fe, lead: '' })); }}
              placeholder="e.g. Sofia Almeida"
            />
          </Field>
          <Field label="Additional members" htmlFor="t-members" error={teamErrors.members} hint="Optional — separate names with commas.">
            <input
              id="t-members" type="text" className="input" value={teamForm.members} maxLength={300}
              onChange={(e) => { setTeamForm((f) => ({ ...f, members: e.target.value })); setTeamErrors((fe) => ({ ...fe, members: '' })); }}
              placeholder="e.g. Rui Santos, Inês Pereira"
            />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Delete cleaning task?"
        message={`This removes the ${deleting ? CLEANING_TYPES[deleting.type].toLowerCase() : ''} task at ${deleting?.propertyName ?? 'this property'}, including its checklist and photo evidence. This cannot be undone.`}
        confirmLabel="Delete task"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleting(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
