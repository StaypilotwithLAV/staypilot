import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError, errorMessage } from '../lib/api';
import { Button, Field, Spinner } from '../components/ui';
import { BrandMark } from '../components/Layout';
import { IconAlertCircle, IconCheck, IconEye, IconEyeOff, IconLock } from '../components/icons';

const DEMO_EMAIL = 'demo@staypilot.io';
const DEMO_PASSWORD = 'staypilot2026';

const FEATURES = [
  'One dashboard for every property, stay and task',
  'Cleaning turns and maintenance tickets kept in sync',
  'Inventory par levels that warn you before guests notice',
];

export default function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: string } | null)?.from;
  const redirectTo = from && from.startsWith('/') ? from : '/';

  if (!loading && user) return <Navigate to={redirectTo} replace />;

  const validate = () => {
    const next: { email?: string; password?: string } = {};
    if (!email.trim()) next.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) next.email = 'Enter a valid email address';
    if (!password) next.password = 'Password is required';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setErrors({ email: err.fields.email, password: err.fields.password });
      }
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const useDemo = () => {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setErrors({});
    setFormError(null);
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-navy-900 lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div className="pointer-events-none absolute -left-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-teal-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -right-24 h-[26rem] w-[26rem] rounded-full bg-teal-400/10 blur-3xl" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)',
            backgroundSize: '56px 56px',
          }}
        />

        <div className="relative">
          <BrandMark size="lg" />
        </div>

        <div className="relative max-w-lg">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-teal-400/25 bg-teal-400/10 px-3 py-1 text-xs font-semibold text-teal-200">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-300" />
            Property operations platform
          </p>
          <h1 className="text-[2.6rem] font-semibold leading-[1.1] tracking-tight text-white xl:text-5xl">
            Hospitality operations, <span className="text-teal-300">made simple.</span>
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-navy-200">
            StayPilot brings bookings, housekeeping, maintenance and stock into one calm workspace — so every stay runs smoothly.
          </p>
          <ul className="mt-8 space-y-3.5">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-3 text-sm text-navy-100">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-400/20 text-teal-300">
                  <IconCheck className="h-3 w-3" />
                </span>
                {f}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-6 text-xs text-navy-300">
          <span>© {new Date().getFullYear()} StayPilot</span>
          <span className="h-1 w-1 rounded-full bg-navy-500" />
          <span>Secure workspace access</span>
        </div>
      </aside>

      {/* Form side */}
      <main className="flex min-h-screen flex-col">
        <div className="flex items-center justify-between px-5 pt-5 lg:hidden">
          <BrandMark dark />
        </div>

        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-[400px]">
            <div className="mb-8">
              <h2 className="text-[26px] font-semibold tracking-tight text-navy-900">Welcome back</h2>
              <p className="mt-1.5 text-sm text-slate-500">Sign in to your StayPilot workspace to pick up where you left off.</p>
            </div>

            {formError && (
              <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
                <IconAlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={onSubmit} noValidate className="space-y-4">
              <Field label="Work email" htmlFor="email" error={errors.email}>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  className="input"
                  aria-invalid={errors.email ? 'true' : undefined}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                />
              </Field>

              <Field label="Password" htmlFor="password" error={errors.password}>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="input pr-11"
                    aria-invalid={errors.password ? 'true' : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-navy-700"
                  >
                    {showPassword ? <IconEyeOff className="h-4.5 w-4.5" /> : <IconEye className="h-4.5 w-4.5" />}
                  </button>
                </div>
              </Field>

              <Button type="submit" size="lg" loading={submitting} className="mt-2 w-full">
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

            <div className="mt-7 rounded-2xl border border-dashed border-teal-300/70 bg-teal-50/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[13px] font-semibold text-navy-900">Explore the demo workspace</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Use the seeded demo account to review realistic sample data.
                  </p>
                </div>
                <IconLock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-teal-600" />
              </div>
              <dl className="mt-3 grid grid-cols-1 gap-1.5 text-xs">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-2">
                  <dt className="text-slate-500">Email</dt>
                  <dd className="font-mono font-medium text-navy-900">{DEMO_EMAIL}</dd>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-2">
                  <dt className="text-slate-500">Password</dt>
                  <dd className="font-mono font-medium text-navy-900">{DEMO_PASSWORD}</dd>
                </div>
              </dl>
              <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={useDemo} disabled={submitting}>
                Use demo credentials
              </Button>
            </div>

            <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-slate-400">
              {loading ? <Spinner className="h-3.5 w-3.5" /> : <IconLock className="h-3.5 w-3.5" />}
              Protected by an encrypted, HTTP-only session cookie
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
