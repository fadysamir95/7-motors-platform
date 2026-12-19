'use client';
import { Suspense, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiGet, apiPost } from '@/lib/api';
import { mergeGuestCart } from '@/lib/cart';
import { useLocale } from '@/components/LocaleProvider';
import { STAFF_ROLES } from '@/components/admin/AdminContext';
import CarLoader from '@/components/ui/CarLoader';

const field =
  'mt-1.5 h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** Only same-site paths are accepted as a return address, so the form cannot be used to bounce people to another site. */
function safeNext(value: string | null): string | null {
  return value && /^\/(?![/\\])/.test(value) ? value : null;
}

function LoginForm() {
  const { t } = useLocale();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) {
      setError(t('lgRequired'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiPost('/auth/login', { email: email.trim(), password });
      localStorage.setItem('token', res.accessToken);
      await mergeGuestCart(); // the cart built before signing in follows the account (never blocks the sign-in)
      // Staff land on the dashboard, everyone else where they came from (or the home page).
      let staff = false;
      try {
        const me: { roles?: { role: { name: string } }[] } = await apiGet('/auth/me');
        staff = (me?.roles ?? []).some((r) => STAFF_ROLES.includes(r.role.name));
      } catch {
        staff = false;
      }
      router.push(next ?? (staff ? '/admin' : '/'));
    } catch {
      setError(t('lgInvalid'));
      setBusy(false);
    }
  };

  return (
    <div className="container-xl grid min-h-[70vh] place-items-center py-10">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-card shadow-[0_20px_60px_-30px_rgb(0_0_0/0.4)]">
        <div className="bg-brand-ink px-6 py-6 text-center">
          <Image src="/brand/logo-dark-bg.png" alt="SEVEN MOTORS" width={3122} height={676} sizes="180px" className="mx-auto h-9 w-auto" />
        </div>
        <form onSubmit={submit} noValidate className="space-y-4 px-6 py-7">
          <div>
            <h1 className="text-2xl font-extrabold text-brand-ink">{t('login')}</h1>
            <p className="mt-1 text-sm text-muted">{t('lgSubtitle')}</p>
          </div>

          <div>
            <label htmlFor="lg-email" className="text-sm font-bold text-brand-ink">{t('lgEmail')}</label>
            <input
              id="lg-email"
              type="email"
              dir="ltr"
              autoComplete="username"
              inputMode="email"
              autoFocus
              className={`${field} text-start`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(error)}
              suppressHydrationWarning
            />
          </div>

          <div>
            <label htmlFor="lg-password" className="text-sm font-bold text-brand-ink">{t('lgPassword')}</label>
            <div className="relative">
              <input
                id="lg-password"
                type={show ? 'text' : 'password'}
                dir="ltr"
                autoComplete="current-password"
                className={`${field} pr-20 text-start`}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(error)}
                suppressHydrationWarning
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-pressed={show}
                className="absolute right-2 top-1/2 mt-0.5 -translate-y-1/2 rounded-lg px-3 py-1.5 text-sm font-bold text-brand-ink/70 transition hover:bg-brand-ink/10 hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
              >
                {show ? t('lgHide') : t('lgShow')}
              </button>
            </div>
          </div>

          {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p> : null}

          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-70"
          >
            {busy ? (
              <>
                <CarLoader size="xs" className="[&>svg]:w-9" />
                {t('lgSigningIn')}
              </>
            ) : (
              t('login')
            )}
          </button>

          <p className="text-center text-sm">
            <Link href="/" className="font-semibold text-brand-ink/70 underline-offset-4 hover:text-brand-ink hover:underline">{t('lgBack')}</Link>
          </p>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
