import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import type {
  CleanChecklistItem, CleanPhoto, CleaningStatus, CleaningTaskDetail,
} from '../lib/types';
import { formatDateTime, formatTime, timeAgo } from '../lib/format';
import {
  CLEAN_READINESS, CLEANING_STATUS, INSPECTION_STATUS, readinessTone, cleaningStatusTone, inspectionTone,
} from '../lib/status';
import { useToast } from '../context/ToastContext';
import {
  Avatar, Badge, Button, Modal, Spinner, cn,
} from './ui';
import {
  IconAlert, IconCheck, IconCheckCircle, IconClock, IconPlus, IconRefresh, IconTrash, IconUsers, IconX,
} from './icons';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS = 25;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

function PhotoThumb({
  photo, onOpen, onDelete, deleting, canDelete,
}: {
  photo: CleanPhoto; onOpen: () => void; onDelete: () => void; deleting: boolean; canDelete: boolean;
}) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onOpen}
        className="block h-20 w-20 overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200 transition hover:ring-2 hover:ring-teal-500 focus-visible:outline-2 focus-visible:outline-teal-600"
        aria-label={`View photo evidence${photo.caption ? `: ${photo.caption}` : ''}`}
      >
        <img
          src={api.cleaning.photoUrl(photo.id)}
          alt={photo.caption || 'Cleaning evidence photo'}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </button>
      {canDelete && (
        <button
          type="button"
          onClick={onDelete}
          disabled={deleting}
          aria-label={`Delete photo evidence${photo.caption ? `: ${photo.caption}` : ''}`}
          className="absolute -right-1.5 -top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-slate-500 shadow ring-1 ring-slate-200 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
        >
          {deleting ? <Spinner className="h-3 w-3" /> : <IconX className="h-3.5 w-3.5" />}
        </button>
      )}
    </div>
  );
}

function UploadButton({
  label, busy, disabled, onFile, small,
}: {
  label: string; busy: boolean; disabled?: boolean; onFile: (file: File) => void; small?: boolean;
}) {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onFile(file);
  };
  return (
    <label
      className={cn(
        'inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors',
        small ? 'h-8.5 px-3 text-[13px]' : 'h-10 px-4 text-sm',
        'bg-white text-navy-800 ring-1 ring-slate-300 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy-500',
        disabled && 'pointer-events-none opacity-50',
      )}
    >
      {busy ? <Spinner className="h-4 w-4" /> : <IconPlus className="h-4 w-4" />}
      {busy ? 'Uploading…' : label}
      <input
        type="file"
        accept={ALLOWED_TYPES.join(',')}
        className="sr-only"
        disabled={disabled || busy}
        onChange={onChange}
      />
    </label>
  );
}

export default function CleanDetailModal({
  taskId, onClose, onChanged,
}: {
  taskId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [detail, setDetail] = useState<CleaningTaskDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [inspNotes, setInspNotes] = useState('');
  const [inspectionBusy, setInspectionBusy] = useState<'pass' | 'fail' | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [lightbox, setLightbox] = useState<CleanPhoto | null>(null);

  const load = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(await api.cleaning.get(taskId));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    setInspNotes('');
    setCaption('');
    setLightbox(null);
    if (taskId) void load();
  }, [taskId, load]);

  const apply = (updated: CleaningTaskDetail) => {
    setDetail(updated);
    onChanged();
  };

  const toggleItem = async (item: CleanChecklistItem) => {
    if (!detail) return;
    setBusyItem(item.id);
    try {
      const updated = await api.cleaning.toggleItem(detail.id, item.id, { done: !item.done });
      apply(updated);
      if (updated.clean.progress.remaining === 0 && updated.clean.readiness === 'awaiting_inspection') {
        toast.success('Checklist complete — awaiting quality inspection.');
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyItem(null);
    }
  };

  const uploadPhoto = async (file: File, itemId: string | null) => {
    if (!detail) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error('Upload a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      toast.error('Photo must be 5 MB or smaller.');
      return;
    }
    if (detail.clean.photoCount >= MAX_PHOTOS) {
      toast.error(`A task can hold up to ${MAX_PHOTOS} evidence photos.`);
      return;
    }
    const key = itemId || 'general';
    setUploading(key);
    try {
      const res = await api.cleaning.uploadPhoto(detail.id, file, {
        itemId,
        caption: itemId ? '' : caption.trim(),
      });
      setDetail((d) => (d ? { ...d, clean: res.clean } : d));
      if (!itemId) setCaption('');
      onChanged();
      toast.success('Photo evidence added.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(null);
    }
  };

  const removePhoto = async (photo: CleanPhoto) => {
    if (!detail) return;
    setPhotoBusy(photo.id);
    try {
      const res = await api.cleaning.removePhoto(detail.id, photo.id);
      setDetail((d) => (d ? { ...d, clean: res.clean } : d));
      onChanged();
      if (lightbox?.id === photo.id) setLightbox(null);
      toast.success('Photo evidence removed.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPhotoBusy(null);
    }
  };

  const runInspection = async (result: 'pass' | 'fail') => {
    if (!detail) return;
    if (result === 'fail' && inspNotes.trim().length < 3) {
      toast.error('Add a short note so the cleaner knows what to fix.');
      return;
    }
    setInspectionBusy(result);
    try {
      const updated = await api.cleaning.inspect(detail.id, { result, notes: inspNotes.trim() });
      apply(updated);
      setInspNotes('');
      toast.success(
        result === 'pass'
          ? 'Inspection passed — property is Guest ready.'
          : 'Inspection failed — returned to the cleaning queue.',
      );
    } catch (err) {
      if (err instanceof ApiError && (err.fields?.checklist || err.fields?.notes)) {
        toast.error(err.fields.checklist || err.fields.notes || errorMessage(err));
      } else toast.error(errorMessage(err));
    } finally {
      setInspectionBusy(null);
    }
  };

  const changeStatus = async (status: CleaningStatus) => {
    if (!detail) return;
    setStatusBusy(true);
    try {
      const updated = await api.cleaning.update(detail.id, { status });
      apply(updated);
      if (status === 'todo') toast.success('Task reopened for work.');
      else if (status === 'done') toast.success('Task completed.');
      else if (status === 'in_progress') toast.success('Cleaning started.');
      else toast.success(`Task marked ${CLEANING_STATUS[status].toLowerCase()}.`);
    } catch (err) {
      if (err instanceof ApiError && err.fields?.status) toast.error(err.fields.status);
      else toast.error(errorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  };

  const clean = detail?.clean;
  const readiness = clean?.readiness ?? 'not_ready';
  const locked = readiness === 'guest_ready' || detail?.status === 'done';
  const allDone = (clean?.progress.remaining ?? 1) === 0;
  const failedInspection = clean?.inspection.status === 'failed';
  const now = Date.now();
  const arrivalSoon = Boolean(
    clean?.nextCheckInAt
    && readiness !== 'guest_ready'
    && Date.parse(clean.nextCheckInAt) - now <= 24 * 3600_000,
  );
  const atRisk = Boolean(detail && readiness !== 'guest_ready' && (detail.overdue || arrivalSoon));

  const zones = clean?.progress.zones ?? [];
  const generalPhotos = clean?.photos ?? [];

  const footer = detail ? (
    <>
      <Button variant="ghost" onClick={onClose} className="sm:mr-auto">Close</Button>
      {detail.status === 'todo' && readiness !== 'guest_ready' && (
        <Button variant="secondary" loading={statusBusy} onClick={() => void changeStatus('in_progress')}>
          Start cleaning
        </Button>
      )}
      {detail.status === 'in_progress' && (
        <Button variant="secondary" disabled={statusBusy} onClick={() => void changeStatus('blocked')}>
          Block task
        </Button>
      )}
      {detail.status === 'blocked' && (
        <Button variant="secondary" loading={statusBusy} onClick={() => void changeStatus('todo')}>
          Unblock
        </Button>
      )}
      {!locked && allDone && (
        <Button icon={<IconCheckCircle className="h-4 w-4" />} loading={statusBusy} onClick={() => void changeStatus('done')}>
          Mark task done
        </Button>
      )}
      {(detail.status === 'done' || readiness === 'guest_ready') && (
        <Button variant="secondary" icon={<IconRefresh className="h-4 w-4" />} loading={statusBusy} onClick={() => void changeStatus('todo')}>
          Reopen for work
        </Button>
      )}
    </>
  ) : undefined;

  return (
    <>
      <Modal
        open={!!taskId}
        onClose={onClose}
        busy={busyItem !== null || statusBusy || inspectionBusy !== null || uploading !== null}
        size="lg"
        title={detail ? detail.propertyName : 'StayPilot Clean™'}
        subtitle={detail
          ? `${detail.type === 'turnover' ? 'Turnover clean' : detail.type.replace('_', ' ')} · ${detail.teamName ? `${detail.teamName} (team)` : detail.assignee || 'Unassigned'}`
          : 'Loading task workspace…'}
        footer={footer}
      >
        {loading && !detail && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-500">
            <Spinner className="h-6 w-6 text-teal-600" />
            <p className="text-sm">Loading checklist…</p>
          </div>
        )}

        {error && !detail && (
          <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
            <IconAlert className="h-6 w-6 text-rose-500" />
            <p className="text-sm text-slate-600">{error}</p>
            <Button variant="secondary" size="sm" icon={<IconRefresh className="h-4 w-4" />} onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}

        {detail && clean && (
          <div className="space-y-6">
            {/* Status strip */}
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={readinessTone(readiness)} dot>{CLEAN_READINESS[readiness]}</Badge>
              <Badge tone={cleaningStatusTone(detail.status)}>{CLEANING_STATUS[detail.status]}</Badge>
              {detail.overdue && <Badge tone="rose" dot>Overdue</Badge>}
              {detail.teamName ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <IconUsers className="h-4 w-4 text-slate-400" />
                  {detail.teamName}
                  {detail.teamMembers && detail.teamMembers.length > 0 && (
                    <span className="text-slate-400">· {detail.teamMembers.join(', ')}</span>
                  )}
                </span>
              ) : detail.assignee ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Avatar name={detail.assignee} className="h-6 w-6 text-[10px]" />
                  {detail.assignee}
                </span>
              ) : (
                <span className="text-xs italic text-slate-400">Unassigned</span>
              )}
            </div>

            {atRisk && (
              <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
                <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Property may not be ready for incoming guests</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-rose-600">
                    {detail.overdue
                      ? 'The turnover deadline has passed and this property is not Guest ready.'
                      : 'The next guest arrives within 24 hours and this property is not Guest ready.'}
                  </p>
                </div>
              </div>
            )}

            {failedInspection && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
                <p className="font-semibold">Inspection failed — fixes required</p>
                <p className="mt-1 text-xs leading-relaxed">
                  {clean.inspection.notes || 'The inspector returned this turnover to the cleaners.'}
                </p>
                <p className="mt-1 text-[11px] text-rose-600">
                  {clean.inspection.inspectedBy || 'Inspector'} · {clean.inspection.inspectedAt ? timeAgo(clean.inspection.inspectedAt) : 'just now'}
                </p>
              </div>
            )}

            {/* Turnover window */}
            <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-navy-900">
                  <IconClock className="h-4 w-4 text-teal-600" />
                  Turnover window
                </h3>
                {detail.overdue && <Badge tone="rose">Deadline passed</Badge>}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Guest check-out</p>
                  <p className="mt-1 text-sm font-semibold text-navy-900">
                    {clean.checkoutAt ? formatDateTime(clean.checkoutAt) : detail.scheduledFor ? formatDateTime(detail.scheduledFor) : '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Next check-in</p>
                  <p className="mt-1 text-sm font-semibold text-navy-900">
                    {clean.nextCheckInAt ? formatDateTime(clean.nextCheckInAt) : 'No upcoming arrival'}
                  </p>
                  {clean.nextCheckInAt && (
                    <p className="mt-0.5 text-[11px] text-slate-500">Guest arrival at {formatTime(clean.nextCheckInAt)}</p>
                  )}
                </div>
                <div className={cn('rounded-xl bg-white p-3 ring-1 ring-slate-200/70', atRisk && 'ring-rose-200')}>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Turnover deadline</p>
                  <p className={cn('mt-1 text-sm font-semibold', atRisk ? 'text-rose-700' : 'text-navy-900')}>
                    {formatDateTime(clean.dueAt || detail.scheduledFor)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {clean.dueSource === 'check_in'
                      ? 'Due before the next arrival'
                      : clean.dueSource === 'turnover_hours'
                        ? 'Within the default turnover window'
                        : 'Scheduled cleaning slot'}
                  </p>
                </div>
              </div>
              <p className="mt-2.5 text-xs text-slate-500">
                Cleaners have from {clean.checkoutAt ? formatTime(clean.checkoutAt) : 'check-out'} to{' '}
                {clean.nextCheckInAt ? formatTime(clean.nextCheckInAt) : formatTime(clean.dueAt || detail.scheduledFor)} to finish this turnover.
              </p>
            </section>

            {/* Progress */}
            <section>
              <div className="mb-2 flex items-end justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Cleaning progress</h3>
                  <p className="text-xs text-slate-500">
                    {clean.progress.done} of {clean.progress.total} checklist items complete
                    {clean.progress.remaining > 0 ? ` · ${clean.progress.remaining} remaining` : ''}
                  </p>
                </div>
                <span className="text-2xl font-semibold leading-none tracking-tight text-navy-900">{clean.progress.pct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={clean.progress.pct} aria-label="Cleaning checklist progress">
                <div
                  className={cn('h-full rounded-full transition-all duration-300', clean.progress.pct === 100 ? 'bg-emerald-500' : 'bg-teal-500')}
                  style={{ width: `${clean.progress.pct}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {zones.map((z) => {
                  const complete = z.total > 0 && z.done === z.total;
                  return (
                    <span
                      key={`${z.id}|${z.label}`}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ring-1 ring-inset',
                        complete ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15' : z.done > 0 ? 'bg-teal-50 text-teal-700 ring-teal-600/15' : 'bg-slate-100 text-slate-600 ring-slate-500/15',
                      )}
                    >
                      {z.label}
                      <span className="opacity-70">{z.done}/{z.total}</span>
                    </span>
                  );
                })}
              </div>
            </section>

            {/* Checklist by room */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-navy-900">Room-by-room checklist</h3>
                {locked && (
                  <span className="text-[11px] text-slate-400">Reopen the task to edit</span>
                )}
              </div>

              {zones.map((zone) => {
                const items = clean.checklist.filter((i) => i.zone === zone.id && i.zoneLabel === zone.label);
                if (items.length === 0) return null;
                const complete = zone.total > 0 && zone.done === zone.total;
                return (
                  <div key={`${zone.id}|${zone.label}`} className="overflow-hidden rounded-2xl border border-slate-200">
                    <div className={cn(
                      'flex items-center justify-between gap-3 border-b px-4 py-3',
                      complete ? 'border-emerald-100 bg-emerald-50/60' : 'border-slate-100 bg-slate-50/70',
                    )}>
                      <h4 className="text-sm font-semibold text-navy-900">{zone.label}</h4>
                      <span className={cn(
                        'rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold',
                        complete ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-600 ring-1 ring-slate-200',
                      )}>
                        {zone.done}/{zone.total}
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100 bg-white">
                      {items.map((item) => {
                        const itemBusy = busyItem === item.id;
                        const canEdit = !locked;
                        return (
                          <li key={item.id} className={cn('px-4 py-3.5', item.done && 'bg-slate-50/40')}>
                            <div className="flex items-start gap-3">
                              <input
                                type="checkbox"
                                checked={item.done}
                                disabled={!canEdit || busyItem !== null}
                                onChange={() => void toggleItem(item)}
                                aria-label={`Mark "${item.label}" as ${item.done ? 'not done' : 'done'}`}
                                className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 text-teal-600 accent-teal-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:cursor-not-allowed"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                                  <p className={cn('text-sm font-semibold', item.done ? 'text-slate-500 line-through decoration-slate-300' : 'text-navy-900')}>
                                    {item.label}
                                  </p>
                                  {itemBusy && <Spinner className="h-3.5 w-3.5 text-teal-600" />}
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.instruction}</p>

                                {item.done && (item.doneBy || item.doneAt) && (
                                  <p className="mt-1.5 text-[11px] text-emerald-700">
                                    Completed{item.doneBy ? ` by ${item.doneBy}` : ''}
                                    {item.doneAt ? ` · ${timeAgo(item.doneAt)}` : ''}
                                  </p>
                                )}

                                {(item.photos.length > 0 || (!locked && clean.photoCount < MAX_PHOTOS)) && (
                                  <div className="mt-3 flex flex-wrap items-center gap-2">
                                    {item.photos.map((p) => (
                                      <PhotoThumb
                                        key={p.id}
                                        photo={p}
                                        onOpen={() => setLightbox(p)}
                                        onDelete={() => void removePhoto(p)}
                                        deleting={photoBusy === p.id}
                                        canDelete={!locked}
                                      />
                                    ))}
                                    {!locked && clean.photoCount < MAX_PHOTOS && (
                                      <UploadButton
                                        small
                                        label={item.photos.length > 0 ? 'Add photo' : 'Photo'}
                                        busy={uploading === item.id}
                                        disabled={uploading !== null}
                                        onFile={(file) => void uploadPhoto(file, item.id)}
                                      />
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </section>

            {/* General evidence */}
            <section className="rounded-2xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">General photo evidence</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Optional — attachment photos that aren't tied to a single checklist item ({clean.photoCount}/{MAX_PHOTOS} total).
                  </p>
                </div>
              </div>

              {generalPhotos.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-3">
                  {generalPhotos.map((p) => (
                    <div key={p.id} className="space-y-1">
                      <PhotoThumb
                        photo={p}
                        onOpen={() => setLightbox(p)}
                        onDelete={() => void removePhoto(p)}
                        deleting={photoBusy === p.id}
                        canDelete={!locked}
                      />
                      {p.caption && <p className="max-w-[80px] truncate text-[11px] text-slate-500">{p.caption}</p>}
                    </div>
                  ))}
                </div>
              )}

              {!locked && clean.photoCount < MAX_PHOTOS && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    maxLength={140}
                    placeholder="Optional caption, e.g. folded linen in main closet"
                    aria-label="Photo caption"
                    className="input flex-1"
                    disabled={uploading !== null}
                  />
                  <UploadButton
                    label="Upload photo"
                    busy={uploading === 'general'}
                    disabled={uploading !== null}
                    onFile={(file) => void uploadPhoto(file, null)}
                  />
                </div>
              )}
              {!locked && clean.photoCount >= MAX_PHOTOS && (
                <p className="mt-3 text-xs text-amber-700">This task has reached the {MAX_PHOTOS}-photo limit.</p>
              )}
              {locked && clean.photoCount === 0 && (
                <p className="mt-3 text-xs italic text-slate-400">No photo evidence was attached to this task.</p>
              )}
            </section>

            {/* Final quality inspection */}
            <section className={cn(
              'rounded-2xl border p-4',
              readiness === 'guest_ready'
                ? 'border-emerald-200 bg-emerald-50/60'
                : readiness === 'awaiting_inspection'
                  ? 'border-teal-200 bg-teal-50/40'
                  : 'border-slate-200 bg-slate-50/50',
            )}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-navy-900">Final quality inspection</h3>
                <Badge tone={inspectionTone(clean.inspection.status)} dot>
                  {INSPECTION_STATUS[clean.inspection.status]}
                </Badge>
              </div>

              {readiness === 'guest_ready' ? (
                <div className="mt-3">
                  <p className="flex items-start gap-2 text-sm font-semibold text-emerald-800">
                    <IconCheckCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    Guest ready — final quality inspection passed
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-emerald-700">
                    {clean.inspection.notes || 'All checklist items verified.'}
                  </p>
                  <p className="mt-1.5 text-[11px] text-emerald-700/80">
                    Inspected by {clean.inspection.inspectedBy || '—'}
                    {clean.inspection.inspectedAt ? ` · ${formatDateTime(clean.inspection.inspectedAt)}` : ''}
                  </p>
                </div>
              ) : readiness === 'awaiting_inspection' ? (
                <div className="mt-3 space-y-3">
                  <p className="text-xs leading-relaxed text-slate-600">
                    Every checklist item is complete. A supervisor must review the property before it can be marked
                    Guest ready. {clean.photoCount > 0 ? `${clean.photoCount} evidence photo${clean.photoCount === 1 ? '' : 's'} available for review.` : 'No photo evidence was attached — inspect the property directly.'}
                  </p>
                  <div>
                    <label htmlFor="inspection-notes" className="label">Inspection notes</label>
                    <textarea
                      id="inspection-notes"
                      rows={2}
                      maxLength={600}
                      value={inspNotes}
                      onChange={(e) => setInspNotes(e.target.value)}
                      placeholder="e.g. Bathrooms spotless, beds remade, kitchen restocked. Ready for 15:00 arrival."
                      className="input resize-y"
                      disabled={inspectionBusy !== null}
                    />
                    <p className="mt-1 text-[11px] text-slate-500">Required if you fail the inspection; optional on a pass.</p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      className="flex-1"
                      icon={<IconCheck className="h-4 w-4" />}
                      loading={inspectionBusy === 'pass'}
                      disabled={inspectionBusy !== null}
                      onClick={() => void runInspection('pass')}
                    >
                      Pass inspection — Guest ready
                    </Button>
                    <Button
                      variant="secondary"
                      className="flex-1 text-rose-700 ring-rose-200 hover:bg-rose-50"
                      icon={<IconAlert className="h-4 w-4" />}
                      loading={inspectionBusy === 'fail'}
                      disabled={inspectionBusy !== null}
                      onClick={() => void runInspection('fail')}
                    >
                      Fail — return to cleaners
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Inspection unlocks when every checklist item is complete
                      {clean.progress.remaining > 0 ? ` (${clean.progress.remaining} remaining).` : '.'}
                    </span>
                  </div>
                  {clean.inspection.status === 'failed' && clean.inspection.notes && (
                    <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
                      Last failure note: {clean.inspection.notes}
                    </p>
                  )}
                </div>
              )}
            </section>

            {detail.notes && (
              <section className="rounded-2xl border border-slate-200 p-4">
                <h3 className="text-sm font-semibold text-navy-900">Task instructions</h3>
                <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-600">{detail.notes}</p>
              </section>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!lightbox}
        onClose={() => setLightbox(null)}
        size="lg"
        title="Photo evidence"
        subtitle={lightbox ? `${lightbox.caption || 'Cleaning evidence'}${lightbox.uploadedBy ? ` · ${lightbox.uploadedBy}` : ''}${lightbox.uploadedAt ? ` · ${formatDateTime(lightbox.uploadedAt)}` : ''}` : undefined}
        footer={lightbox ? (
          <>
            {detail && !locked && (
              <Button
                variant="secondary"
                className="text-rose-700 ring-rose-200 hover:bg-rose-50"
                icon={<IconTrash className="h-4 w-4" />}
                loading={photoBusy === lightbox.id}
                onClick={() => void removePhoto(lightbox)}
              >
                Delete photo
              </Button>
            )}
            <Button variant="secondary" onClick={() => setLightbox(null)}>Close</Button>
          </>
        ) : undefined}
      >
        {lightbox && (
          <img
            src={api.cleaning.photoUrl(lightbox.id)}
            alt={lightbox.caption || 'Cleaning evidence photo'}
            className="mx-auto max-h-[65vh] w-auto rounded-xl object-contain"
          />
        )}
      </Modal>
    </>
  );
}
