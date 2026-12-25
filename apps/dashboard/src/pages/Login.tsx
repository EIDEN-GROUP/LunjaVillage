import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ApiError, errorMessage } from '../lib/api';
import logoNavy from '../assets/horizontal-navy.svg';
import villagePhoto from '../assets/login-village.jpg';
import { goAfterLogin, isLoginPortalHost } from '../lib/authUrls';
import { Button, Field, Input } from '../components/ui';

function loginErrorText(err: unknown): { title: string; body: string } {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'INVALID_CREDENTIALS':
        return { title: 'Connexion impossible', body: 'E-mail ou mot de passe incorrect. Vérifiez et réessayez.' };
      case 'ACCOUNT_LOCKED': {
        const until = (err.details as { lockedUntil?: string; until?: string } | undefined)?.lockedUntil ?? (err.details as { until?: string } | undefined)?.until;
        return {
          title: 'Compte bloqué pour le moment',
          body: until
            ? `Trop d'essais. Réessayez après ${new Date(until).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.`
            : 'Trop d\'essais. Attendez quelques minutes avant de réessayer.',
        };
      }
      case 'RATE_LIMITED':
        return { title: 'Trop d\'essais', body: 'Trop d\'essais. Réessayez dans quelques minutes.' };
      case 'ACCOUNT_DISABLED':
        return { title: 'Compte désactivé', body: 'Ce compte est désactivé. Contactez la direction.' };
      case 'INVALID_CODE':
        return { title: 'Code incorrect', body: 'Ce code n\'est pas bon ou a expiré. Entrez le code actuel à 6 chiffres.' };
      default:
        return { title: 'Connexion impossible', body: err.message };
    }
  }
  return { title: 'Connexion impossible', body: errorMessage(err) };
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
    return <div className="flex min-h-screen items-center justify-center bg-canvas text-[15px] font-medium text-ink-500">Redirection…</div>;
  }

  const onCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError({ title: 'Informations manquantes', body: 'Entrez votre e-mail et votre mot de passe.' });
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
      setError({ title: 'Code incorrect', body: 'Entrez le code à 6 chiffres de votre application.' });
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
    <div role="alert" className="mt-6 rounded-[18px] bg-danger-100/70 px-5 py-4">
      <div className="text-[15px] font-medium text-danger-700">{error.title}</div>
      <div className="mt-0.5 text-[15px] leading-relaxed text-danger-700/90">{error.body}</div>
    </div>
  ) : null;

  return (
    <div className="min-h-screen bg-canvas p-3 sm:p-5 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-5">
      {/* the village, seen from the sky */}
      <aside className="relative hidden overflow-hidden rounded-[32px] lg:block">
        <img src={villagePhoto} alt="Lunja Village vu du ciel au coucher du soleil, face à l'océan" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: '50% 42%' }} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-10 xl:p-12 text-white">
          <p className="max-w-[16ch] text-[clamp(2.2rem,3.4vw,3.2rem)] leading-[1.08] tracking-tight">Tout le village, au même endroit.</p>
          <p className="mt-4 max-w-[40ch] text-[17px] leading-relaxed text-white/85">Réservations, arrivées, calendriers et canaux de Lunja Village, à Imi Ouaddar.</p>
        </div>
      </aside>

      {/* form */}
      <main className="flex min-h-[calc(100vh-1.5rem)] flex-col rounded-[32px] bg-white sm:min-h-[calc(100vh-2.5rem)]">
        <div className="px-7 pt-8 sm:px-10 sm:pt-10">
          <img src={logoNavy} alt="Lunja Village" className="h-11 w-auto" />
        </div>

        <div className="flex flex-1 items-center justify-center px-7 py-10 sm:px-10">
          <div className="w-full max-w-[420px]">
            {challenge ? (
              <>
                <div className="flex items-center gap-2 text-primary-700">
                  <ShieldCheck size={18} aria-hidden />
                  <span className="text-[14px] font-medium">Double vérification</span>
                </div>
                <h1 className="mt-2 text-[clamp(2rem,3vw,2.6rem)] leading-[1.08] tracking-tight text-ink-900">Entrez votre code</h1>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-600">
                  Tapez le code à 6 chiffres de votre application pour <strong className="font-medium text-ink-800">{email.trim()}</strong>.
                </p>

                {errorBox}

                <form onSubmit={onVerify} className="mt-6 space-y-4" noValidate>
                  <Field label="Code de vérification" htmlFor="totp" required>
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
                  <Button type="submit" variant="primary" size="md" loading={submitting} className="h-14 w-full text-[16px]">
                    Vérifier et se connecter
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallenge(null);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-[15px] font-medium text-ink-600 hover:text-ink-900"
                  >
                    <ArrowLeft size={13} aria-hidden /> Utiliser un autre compte
                  </button>
                </form>
              </>
            ) : (
              <>
                <h1 className="text-[clamp(2.2rem,3vw,2.8rem)] leading-[1.08] tracking-tight text-ink-900">Bon retour</h1>
                <p className="mt-3 text-[17px] leading-relaxed text-ink-600">
                  Connectez‑vous avec votre compte équipe.
                </p>

                {errorBox}

                <form onSubmit={onCredentials} className="mt-7 space-y-4" noValidate>
                  <Field label="E-mail professionnel" htmlFor="email" required>
                    <div className="relative">
                      <Mail size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-400" aria-hidden />
                      <Input
                        id="email"
                        type="email"
                        autoFocus
                        autoComplete="username"
                        placeholder="vous@lunjavillage.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="h-14 pl-11 text-[16px]"
                        aria-invalid={!!error || undefined}
                      />
                    </div>
                  </Field>
                  <Field label="Mot de passe" htmlFor="password" required>
                    <div className="relative">
                      <Lock size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-400" aria-hidden />
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Votre mot de passe"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-14 pr-12 pl-11 text-[16px]"
                        aria-invalid={!!error || undefined}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-2 text-ink-500 hover:bg-ink-100 hover:text-ink-800"
                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      >
                        {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
                      </button>
                    </div>
                  </Field>
                  <Button type="submit" variant="primary" size="md" loading={submitting} className="h-14 w-full text-[16px]">
                    {submitting ? 'Connexion…' : 'Se connecter'}
                  </Button>
                </form>

                <p className="mt-7 text-[15px] leading-relaxed text-ink-500">
                  Mot de passe oublié ? Demandez à la direction.
                </p>
              </>
            )}
          </div>
        </div>

        <footer className="px-7 pb-7 text-[14px] text-ink-500 sm:px-10">
          © {new Date().getFullYear()} Lunja Village · Accès équipe
        </footer>
      </main>
    </div>
  );
}
