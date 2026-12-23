import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ApiError, errorMessage } from '../lib/api';
import { LunjaMark } from '../components/Shell';
import { goAfterLogin, isLoginPortalHost } from '../lib/authUrls';
import { Button, Field, Input } from '../components/ui';

function loginErrorText(err: unknown): { title: string; body: string } {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'INVALID_CREDENTIALS':
        return { title: 'Sign-in failed', body: 'That email and password combination is not correct. Check your details and try again.' };
      case 'ACCOUNT_LOCKED': {
        const until = (err.details as { lockedUntil?: string; until?: string } | undefined)?.lockedUntil ?? (err.details as { until?: string } | undefined)?.until;
        return {
          title: 'Account temporarily locked',
          body: until
            ? `Too many failed attempts. Try again after ${new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`
            : 'Too many failed attempts. Please wait a few minutes before trying again.',
        };
      }
      case 'RATE_LIMITED':
        return { title: 'Too many attempts', body: 'Slow down for a moment: sign-in is rate limited. Try again in a few minutes.' };
      case 'ACCOUNT_DISABLED':
        return { title: 'Account disabled', body: 'This account has been disabled. Contact a general manager to restore access.' };
      case 'INVALID_CODE':
        return { title: 'Invalid code', body: 'That authenticator code is not valid or has expired. Enter the current 6-digit code.' };
      default:
        return { title: 'Sign-in failed', body: err.message };
    }
  }
  return { title: 'Sign-in failed', body: errorMessage(err) };
}

/**
 * Coastal dusk illustration for the sign-in panel. Flat colour fields rather than gradients: the sun sits low
 * over the Atlantic, with the village huts on the headland. Colours follow the Lunja mark (teal water, peach sun).
 */
function CoastArtwork() {
  return (
    <svg viewBox="0 0 800 300" preserveAspectRatio="xMidYMax slice" className="h-full w-full" aria-hidden focusable="false">
      {/* sky sun */}
      <circle cx="596" cy="96" r="58" fill="#f0b27a" />
      <circle cx="596" cy="96" r="58" fill="#b45a46" opacity="0.18" />
      {/* far headland */}
      <path d="M0 150 C 90 138, 150 122, 236 132 C 320 142, 360 160, 430 166 L 430 190 L 0 190 Z" fill="#132135" />
      {/* village huts on the headland */}
      <g>
        <rect x="86" y="126" width="26" height="16" rx="1.5" fill="#f4ede0" />
        <path d="M82 126 L99 113 L116 126 Z" fill="#e7dcc7" />
        <rect x="96" y="132" width="5" height="10" fill="#b45a46" />
        <rect x="128" y="120" width="22" height="14" rx="1.5" fill="#efe6d4" />
        <path d="M124 120 L139 108 L154 120 Z" fill="#dccfb6" />
        <rect x="136" y="125" width="4" height="9" fill="#0f6b78" />
        <rect x="62" y="134" width="18" height="12" rx="1.5" fill="#e9dfcb" />
        <path d="M59 134 L71 124 L83 134 Z" fill="#d6c8ae" />
        <rect x="164" y="132" width="20" height="12" rx="1.5" fill="#efe6d4" />
        <path d="M161 132 L174 122 L187 132 Z" fill="#dccfb6" />
      </g>
      {/* distant sea */}
      <rect x="0" y="188" width="800" height="112" fill="#0c4453" />
      {/* sun reflection */}
      <g fill="#f0b27a">
        <rect x="566" y="196" width="60" height="4" rx="2" opacity="0.55" />
        <rect x="576" y="208" width="40" height="4" rx="2" opacity="0.42" />
        <rect x="584" y="220" width="24" height="3" rx="1.5" opacity="0.32" />
        <rect x="590" y="231" width="12" height="3" rx="1.5" opacity="0.24" />
      </g>
      {/* mid sea band */}
      <path d="M0 224 C 120 214, 210 232, 330 224 C 450 216, 540 234, 660 226 C 720 222, 770 226, 800 224 L 800 300 L 0 300 Z" fill="#0b3a49" />
      {/* wave lines */}
      <g fill="none" stroke="#2b8a9a" strokeWidth="2" strokeLinecap="round" opacity="0.45">
        <path d="M40 248 c 22 -8 42 -8 64 0 s 42 8 64 0" />
        <path d="M250 266 c 22 -8 42 -8 64 0 s 42 8 64 0" />
        <path d="M520 252 c 22 -8 42 -8 64 0 s 42 8 64 0" />
        <path d="M110 280 c 22 -8 42 -8 64 0 s 42 8 64 0" />
        <path d="M610 282 c 22 -8 42 -8 64 0 s 42 8 64 0" />
      </g>
      {/* right headland, closer */}
      <path d="M800 236 C 748 232, 706 244, 668 262 C 642 274, 620 288, 606 300 L 800 300 Z" fill="#102a3b" />
    </svg>
  );
}

export default function LoginPage() {
  const { user, loading, login, verifyMfa } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || null;
  /** Post-login destination: ?returnTo= (login portal / deep links) or the router state from the guarded route. */
  const returnTo = new URLSearchParams(location.search).get('returnTo') ?? from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<{ title: string; body: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (challenge) setCode('');
  }, [challenge]);

  // On the login portal only the sign-in screen is served; everything else goes back to /login.
  if (isLoginPortalHost() && location.pathname !== '/login') {
    return <Navigate to={`/login${location.search}`} replace />;
  }

  // Already signed in (e.g. arrived on the login portal with a valid session): go to the dashboard / returnTo.
  useEffect(() => {
    if (!loading && user) goAfterLogin(returnTo, navigate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user]);
  if (!loading && user) {
    return <div className="flex min-h-screen items-center justify-center bg-canvas text-[13px] font-semibold text-ink-500">Redirecting…</div>;
  }

  const onCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError({ title: 'Missing details', body: 'Enter your work email and password to continue.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await login(email.trim(), password);
      if (res.mfaRequired) {
        setChallenge(res.challengeToken);
        setPassword('');
      } else {
        goAfterLogin(returnTo, navigate);
      }
    } catch (err) {
      setError(loginErrorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  const onVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setError(null);
    if (!/^\d{6}$/.test(code.trim())) {
      setError({ title: 'Invalid code', body: 'Enter the 6-digit code shown in your authenticator app.' });
      return;
    }
    setSubmitting(true);
    try {
      await verifyMfa(challenge, code.trim());
      goAfterLogin(returnTo, navigate);
    } catch (err) {
      setError(loginErrorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  const errorBox = error ? (
    <div role="alert" className="mt-6 rounded-xl border border-danger-600/25 bg-danger-100/70 px-3.5 py-3">
      <div className="text-[13px] font-bold text-danger-700">{error.title}</div>
      <div className="mt-0.5 text-xs leading-relaxed text-danger-700/90">{error.body}</div>
    </div>
  ) : null;

  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
      {/* Identity panel */}
      <aside className="relative hidden overflow-hidden bg-ink-950 text-white lg:flex lg:flex-col">
        <header className="flex items-center gap-3 px-12 pt-10">
          <LunjaMark className="h-10 w-10" />
          <div>
            <div className="font-display text-[19px] leading-tight font-semibold tracking-tight">Lunja Village</div>
            <div className="text-[12px] text-ink-300">Staff operations</div>
          </div>
        </header>

        <div className="flex flex-1 flex-col justify-center px-12 py-10 xl:px-16">
          <h1 className="font-display max-w-[11ch] text-[46px] leading-[1.02] font-medium tracking-tight xl:text-[56px]">
            The village, one desk.
          </h1>
          <p className="mt-5 max-w-[44ch] text-[14.5px] leading-relaxed text-ink-200">
            Reservations, front desk, housekeeping, rates and finance for Lunja Village, on the Atlantic coast at Imi Ouaddar.
          </p>
          <p className="mt-8 text-[12px] text-ink-400">Imi Ouaddar, Taghazout Bay · 30.5901° N, 9.7534° W</p>
        </div>

        <div className="relative h-[32%] min-h-[190px] w-full shrink-0">
          <CoastArtwork />
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex min-h-screen flex-col">
        <div className="flex items-center gap-2.5 px-6 pt-6 lg:hidden">
          <LunjaMark className="h-9 w-9" />
          <div>
            <div className="font-display text-[17px] leading-tight font-semibold tracking-tight text-ink-900">Lunja Village</div>
            <div className="text-[11.5px] text-ink-500">Staff operations</div>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-[380px]">
            {challenge ? (
              <>
                <div className="flex items-center gap-2 text-primary-700">
                  <ShieldCheck size={18} aria-hidden />
                  <span className="text-[12.5px] font-semibold">Two-factor verification</span>
                </div>
                <h1 className="font-display mt-2 text-[34px] leading-[1.08] font-semibold tracking-tight text-ink-900">Enter your code</h1>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink-600">
                  Type the 6-digit code from your authenticator app for <strong className="font-semibold text-ink-800">{email.trim()}</strong>.
                </p>

                {errorBox}

                <form onSubmit={onVerify} className="mt-6 space-y-4" noValidate>
                  <Field label="Authentication code" htmlFor="totp" required>
                    <Input
                      id="totp"
                      autoFocus
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="000000"
                      className="h-12 text-center font-mono text-xl tracking-[0.5em]"
                      maxLength={6}
                      aria-invalid={!!error || undefined}
                    />
                  </Field>
                  <Button type="submit" variant="primary" size="md" loading={submitting} className="h-11 w-full text-sm">
                    Verify and sign in
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallenge(null);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-600 hover:text-ink-900"
                  >
                    <ArrowLeft size={13} aria-hidden /> Use a different account
                  </button>
                </form>
              </>
            ) : (
              <>
                <h1 className="font-display text-[36px] leading-[1.05] font-semibold tracking-tight text-ink-900">Sign in</h1>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink-600">
                  Use your staff account. What you can open depends on your role.
                </p>

                {errorBox}

                <form onSubmit={onCredentials} className="mt-7 space-y-4" noValidate>
                  <Field label="Work email" htmlFor="email" required>
                    <div className="relative">
                      <Mail size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
                      <Input
                        id="email"
                        type="email"
                        autoFocus
                        autoComplete="username"
                        placeholder="you@lunjavillage.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="h-11 pl-9 text-sm"
                        aria-invalid={!!error || undefined}
                      />
                    </div>
                  </Field>
                  <Field label="Password" htmlFor="password" required>
                    <div className="relative">
                      <Lock size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-11 pr-10 pl-9 text-sm"
                        aria-invalid={!!error || undefined}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-ink-500 hover:bg-ink-100 hover:text-ink-800"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                      </button>
                    </div>
                  </Field>
                  <Button type="submit" variant="primary" size="md" loading={submitting} className="h-11 w-full text-sm">
                    {submitting ? 'Signing in…' : 'Sign in'}
                  </Button>
                </form>

                <p className="mt-7 text-[12.5px] leading-relaxed text-ink-500">
                  Accounts and password resets are handled by your general manager in Settings → Users.
                </p>
              </>
            )}
          </div>
        </div>

        <footer className="px-5 pb-6 text-center text-[11.5px] text-ink-500">
          © {new Date().getFullYear()} Lunja Village · Staff access
        </footer>
      </main>
    </div>
  );
}
