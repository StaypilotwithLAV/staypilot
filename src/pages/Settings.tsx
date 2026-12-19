import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../lib/api';
import { useResource } from '../lib/useResource';
import type { Settings as SettingsModel, StaffMember } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Avatar, Badge, Button, Card, CardHeader, ErrorState, Field, ListSkeleton, PageHeader, Toggle, cn,
} from '../components/ui';
import {
  IconBuilding, IconCheck, IconLock, IconSettings, IconUsers, IconCalendar, IconSparkles,
} from '../components/icons';

type TabKey = 'organisation' | 'notifications' | 'operations' | 'account';

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'organisation', label: 'Organisation', icon: <IconBuilding className="h-4 w-4" /> },
  { key: 'notifications', label: 'Notifications', icon: <IconCheck className="h-4 w-4" /> },
  { key: 'operations', label: 'Operations', icon: <IconSettings className="h-4 w-4" /> },
  { key: 'account', label: 'Account', icon: <IconLock className="h-4 w-4" /> },
];

const TIMEZONES = [
  'Europe/Lisbon', 'Europe/London', 'Europe/Paris', 'Europe/Madrid', 'Europe/Rome',
  'Europe/Berlin', 'Europe/Oslo', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore', 'UTC',
];

const CURRENCIES: Array<{ code: string; label: string }> = [
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'GBP', label: 'British pound (£)' },
  { code: 'USD', label: 'US dollar ($)' },
  { code: 'CHF', label: 'Swiss franc (CHF)' },
  { code: 'NOK', label: 'Norwegian krone (NOK)' },
  { code: 'SEK', label: 'Swedish krona (SEK)' },
];

export default function Settings() {
  const toast = useToast();
  const { user, setUser } = useAuth();

  const { data, loading, error, reload } = useResource(async () => {
    const [settings, team] = await Promise.all([api.settings.get(), api.team.list()]);
    return { settings, team };
  });

  const [tab, setTab] = useState<TabKey>('organisation');
  const [draft, setDraft] = useState<SettingsModel | null>(null);
  const [saving, setSaving] = useState(false);
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    if (data?.settings) setDraft(data.settings);
  }, [data?.settings]);

  const dirty = useMemo(() => {
    if (!data?.settings || !draft) return false;
    return JSON.stringify(data.settings) !== JSON.stringify(draft);
  }, [data?.settings, draft]);

  /* ------------------------------ profile form ------------------------------ */
  const [profile, setProfile] = useState({ name: '', email: '' });
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);

  /* ------------------------------ password form ----------------------------- */
  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSaving, setPwdSaving] = useState(false);

  useEffect(() => {
    if (user) setProfile({ name: user.name, email: user.email });
  }, [user]);

  const team: StaffMember[] = data?.team ?? [];

  const saveSettings = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!draft) return;
    setSaving(true);
    setSettingsError(null);
    setSettingsErrors({});
    try {
      const saved = await api.settings.update({ ...draft });
      setDraft(saved);
      toast.success('Workspace settings saved.');
      await reload(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setSettingsErrors(err.fields);
      setSettingsError(errorMessage(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const resetDraft = () => {
    if (data?.settings) {
      setDraft(data.settings);
      setSettingsErrors({});
      setSettingsError(null);
    }
  };

  const onProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileError(null);
    setProfileErrors({});
    try {
      const updated = await api.auth.updateProfile({ name: profile.name, email: profile.email });
      setUser(updated);
      toast.success('Profile updated.');
    } catch (err) {
      if (err instanceof ApiError && err.fields) setProfileErrors(err.fields);
      setProfileError(errorMessage(err));
    } finally {
      setProfileSaving(false);
    }
  };

  const onPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdErrors({});
    if (pwd.newPassword !== pwd.confirmPassword) {
      setPwdErrors({ confirmPassword: 'Passwords do not match' });
      return;
    }
    setPwdSaving(true);
    try {
      await api.auth.changePassword({ currentPassword: pwd.currentPassword, newPassword: pwd.newPassword });
      setPwd({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Password changed. Use it next time you sign in.');
    } catch (err) {
      if (err instanceof ApiError && err.fields) setPwdErrors(err.fields);
      setPwdError(errorMessage(err));
    } finally {
      setPwdSaving(false);
    }
  };

  const settingFieldError = (key: string) => settingsErrors[key] || settingsErrors[`notifications.${key}`] || settingsErrors[`operations.${key}`];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Settings"
        subtitle="Workspace preferences, notifications, operations defaults and your account."
        actions={dirty && tab !== 'account' ? (
          <>
            <Button variant="secondary" onClick={resetDraft} disabled={saving}>Discard</Button>
            <Button onClick={() => void saveSettings()} loading={saving}>Save changes</Button>
          </>
        ) : undefined}
      />

      {loading && !data ? (
        <Card><ListSkeleton rows={6} /></Card>
      ) : error && !data ? (
        <Card><ErrorState message={error} onRetry={() => void reload()} /></Card>
      ) : !draft ? (
        <Card><ListSkeleton rows={6} /></Card>
      ) : (
        <>
          <div className="mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-card" role="tablist" aria-label="Settings sections">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold transition-colors',
                  tab === t.key ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900',
                )}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {settingsError && tab !== 'account' && (
            <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{settingsError}</div>
          )}

          {/* ------------------------------ Organisation ------------------------------ */}
          {tab === 'organisation' && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
              <Card>
                <CardHeader
                  title="Organisation profile"
                  subtitle="How your workspace identifies itself across StayPilot."
                  icon={<IconBuilding className="h-4.5 w-4.5" />}
                />
                <form onSubmit={saveSettings} noValidate className="space-y-5 px-5 py-5">
                  <Field label="Organisation name" htmlFor="s-org" error={settingFieldError('orgName')}>
                    <input id="s-org" className="input" value={draft.orgName}
                      onChange={(e) => setDraft({ ...draft, orgName: e.target.value })}
                      aria-invalid={settingFieldError('orgName') ? 'true' : undefined} />
                  </Field>
                  <Field label="Operations email" htmlFor="s-email" error={settingFieldError('contactEmail')} hint="Where booking confirmations and alert digests are sent.">
                    <input id="s-email" type="email" className="input" value={draft.contactEmail}
                      onChange={(e) => setDraft({ ...draft, contactEmail: e.target.value })}
                      aria-invalid={settingFieldError('contactEmail') ? 'true' : undefined} />
                  </Field>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Timezone" htmlFor="s-tz" error={settingFieldError('timezone')} hint="Used for schedules, reminders and reporting.">
                      <select id="s-tz" className="input" value={draft.timezone}
                        onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}>
                        {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz.replace('_', ' ')}</option>)}
                      </select>
                    </Field>
                    <Field label="Reporting currency" htmlFor="s-currency" error={settingFieldError('currency')} hint="Displayed on bookings, maintenance and inventory value.">
                      <select id="s-currency" className="input" value={draft.currency}
                        onChange={(e) => setDraft({ ...draft, currency: e.target.value })}>
                        {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                      </select>
                    </Field>
                  </div>
                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    {dirty && <span className="mr-auto text-xs font-medium text-amber-700">Unsaved changes</span>}
                    <Button type="submit" loading={saving}>Save changes</Button>
                  </div>
                </form>
              </Card>

              <Card className="self-start">
                <CardHeader title="Workspace team" subtitle="People with access to operations." icon={<IconUsers className="h-4.5 w-4.5" />} />
                <ul className="divide-y divide-slate-100">
                  {team.map((m) => (
                    <li key={m.id} className="flex items-center gap-3 px-5 py-3">
                      <Avatar name={m.name} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-navy-900">{m.name}</p>
                        <p className="truncate text-xs text-slate-500">{m.role}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-slate-100 px-5 py-3.5 text-xs text-slate-500">
                  Team roles are managed by your organisation owner. Team members appear as cleaning and maintenance assignees.
                </p>
              </Card>
            </div>
          )}

          {/* ------------------------------ Notifications ------------------------------ */}
          {tab === 'notifications' && (
            <Card className="max-w-3xl">
              <CardHeader
                title="Notifications"
                subtitle="Choose which operational updates should reach your inbox."
                icon={<IconCheck className="h-4.5 w-4.5" />}
              />
              <form onSubmit={saveSettings} noValidate className="px-5 py-3">
                <div className="divide-y divide-slate-100">
                  <Toggle
                    checked={draft.notifications.bookingEmails}
                    onChange={(v) => setDraft({ ...draft, notifications: { ...draft.notifications, bookingEmails: v } })}
                    label="Booking emails"
                    description="Send a summary email when a new booking is created or a guest's stay begins."
                  />
                  <Toggle
                    checked={draft.notifications.cleaningReminders}
                    onChange={(v) => setDraft({ ...draft, notifications: { ...draft.notifications, cleaningReminders: v } })}
                    label="Cleaning reminders"
                    description="Remind assignees and coordinators before scheduled turnovers and deep cleans."
                  />
                  <Toggle
                    checked={draft.notifications.maintenanceAlerts}
                    onChange={(v) => setDraft({ ...draft, notifications: { ...draft.notifications, maintenanceAlerts: v } })}
                    label="Maintenance alerts"
                    description="Immediate alerts for urgent tickets and unresolved high-priority repairs."
                  />
                  <Toggle
                    checked={draft.notifications.weeklyDigest}
                    onChange={(v) => setDraft({ ...draft, notifications: { ...draft.notifications, weeklyDigest: v } })}
                    label="Weekly digest"
                    description="A Monday-morning summary of occupancy, open work and stock issues."
                  />
                </div>
                {settingsErrors.notifications && <p className="mt-2 text-xs font-medium text-rose-600">{settingsErrors.notifications}</p>}
                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                  {dirty && <span className="mr-auto text-xs font-medium text-amber-700">Unsaved changes</span>}
                  <Button type="submit" loading={saving}>Save changes</Button>
                </div>
              </form>
            </Card>
          )}

          {/* ------------------------------ Operations ------------------------------ */}
          {tab === 'operations' && (
            <Card className="max-w-3xl">
              <CardHeader
                title="Operations defaults"
                subtitle="How StayPilot schedules turnover windows and assigns work."
                icon={<IconSparkles className="h-4.5 w-4.5" />}
              />
              <form onSubmit={saveSettings} noValidate className="space-y-5 px-5 py-5">
                <Field
                  label="Default turnover window (hours)"
                  htmlFor="s-turnover"
                  error={settingFieldError('defaultTurnoverHours')}
                  hint="How long cleaners should have between checkout and the next check-in. 1–24 hours."
                >
                  <div className="flex items-center gap-3">
                    <input
                      id="s-turnover" type="number" min={1} max={24}
                      className="input w-28"
                      value={draft.operations.defaultTurnoverHours}
                      onChange={(e) => setDraft({ ...draft, operations: { ...draft.operations, defaultTurnoverHours: Number(e.target.value) } })}
                      aria-invalid={settingFieldError('defaultTurnoverHours') ? 'true' : undefined}
                    />
                    <span className="text-sm text-slate-500">hours</span>
                  </div>
                </Field>

                <div className="divide-y divide-slate-100 border-y border-slate-100">
                  <Toggle
                    checked={draft.operations.autoAssignCleaners}
                    onChange={(v) => setDraft({ ...draft, operations: { ...draft.operations, autoAssignCleaners: v } })}
                    label="Auto-assign cleaning tasks"
                    description="Suggest an available cleaner when a new turnover is scheduled."
                  />
                  <Toggle
                    checked={draft.operations.autoAssignMaintenance}
                    onChange={(v) => setDraft({ ...draft, operations: { ...draft.operations, autoAssignMaintenance: v } })}
                    label="Auto-assign maintenance tickets"
                    description="Route new tickets to the on-call technician based on category."
                  />
                  <Toggle
                    checked={draft.operations.requireInspection}
                    onChange={(v) => setDraft({ ...draft, operations: { ...draft.operations, requireInspection: v } })}
                    label="Require inspection after deep cleans"
                    description="Deep cleans stay open until an inspection pass is completed."
                  />
                </div>
                {(settingsErrors.operations || settingFieldError('autoAssignCleaners') || settingFieldError('autoAssignMaintenance') || settingFieldError('requireInspection')) && (
                  <p className="text-xs font-medium text-rose-600">{settingsErrors.operations || 'Some operation options were invalid.'}</p>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                  {dirty && <span className="mr-auto text-xs font-medium text-amber-700">Unsaved changes</span>}
                  <Button type="submit" loading={saving}>Save changes</Button>
                </div>
              </form>
            </Card>
          )}

          {/* ------------------------------ Account ------------------------------ */}
          {tab === 'account' && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader title="Your profile" subtitle="Shown on activity entries and colleague views." icon={<IconUsers className="h-4.5 w-4.5" />} />
                <form onSubmit={onProfileSubmit} noValidate className="space-y-5 px-5 py-5">
                  {profileError && (
                    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{profileError}</div>
                  )}
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <Avatar name={profile.name || user?.name || 'User'} className="h-10 w-10 text-sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{profile.name || '—'}</p>
                      <p className="truncate text-xs text-slate-500">{user?.role ? <Badge tone="teal">{user.role}</Badge> : 'Signed in'}</p>
                    </div>
                  </div>
                  <Field label="Full name" htmlFor="a-name" error={profileErrors.name}>
                    <input id="a-name" className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} aria-invalid={profileErrors.name ? 'true' : undefined} />
                  </Field>
                  <Field label="Email address" htmlFor="a-email" error={profileErrors.email} hint="Used as your sign-in identity.">
                    <input id="a-email" type="email" className="input" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} aria-invalid={profileErrors.email ? 'true' : undefined} />
                  </Field>
                  <div className="flex items-center justify-end border-t border-slate-100 pt-4">
                    <Button type="submit" loading={profileSaving} disabled={!profile.name.trim() || !profile.email.trim()}>Save profile</Button>
                  </div>
                </form>
              </Card>

              <Card className="self-start">
                <CardHeader title="Change password" subtitle="Passwords need at least 8 characters." icon={<IconLock className="h-4.5 w-4.5" />} />
                <form onSubmit={onPasswordSubmit} noValidate className="space-y-5 px-5 py-5">
                  {pwdError && (
                    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">{pwdError}</div>
                  )}
                  <Field label="Current password" htmlFor="p-current" error={pwdErrors.currentPassword}>
                    <input id="p-current" type="password" autoComplete="current-password" className="input" value={pwd.currentPassword}
                      onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })} aria-invalid={pwdErrors.currentPassword ? 'true' : undefined} />
                  </Field>
                  <Field label="New password" htmlFor="p-new" error={pwdErrors.newPassword}>
                    <input id="p-new" type="password" autoComplete="new-password" className="input" value={pwd.newPassword}
                      onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })} aria-invalid={pwdErrors.newPassword ? 'true' : undefined} />
                  </Field>
                  <Field label="Confirm new password" htmlFor="p-confirm" error={pwdErrors.confirmPassword}>
                    <input id="p-confirm" type="password" autoComplete="new-password" className="input" value={pwd.confirmPassword}
                      onChange={(e) => setPwd({ ...pwd, confirmPassword: e.target.value })} aria-invalid={pwdErrors.confirmPassword ? 'true' : undefined} />
                  </Field>
                  <div className="flex items-center justify-end border-t border-slate-100 pt-4">
                    <Button type="submit" loading={pwdSaving} disabled={!pwd.currentPassword || !pwd.newPassword || !pwd.confirmPassword}>Update password</Button>
                  </div>
                </form>
              </Card>

              <Card className="xl:col-span-2">
                <div className="flex items-center gap-3 px-5 py-4">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
                    <IconCalendar className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-navy-900">Demo workspace</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      StayPilot currently runs on locally persisted demo data — no payments, no Airbnb API connections and no real guest information. Workspace changes here update the organisation profile, notification preferences and operations defaults stored by this app.
                    </p>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
