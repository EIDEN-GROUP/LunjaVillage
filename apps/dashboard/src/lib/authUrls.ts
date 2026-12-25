/**
 * Deployment topologies for the staff sign-in:
 *
 *  - Same origin (default local dev): the dashboard serves /login itself; VITE_LOGIN_URL is empty.
 *  - Separate login subdomain (production): build the dashboard with
 *      VITE_LOGIN_URL=https://login.lunjavillage.com  VITE_DASHBOARD_URL=https://app.lunjavillage.com
 *    Unauthenticated visitors on the dashboard are sent to the login portal with ?returnTo=<dashboard URL>, and the
 *    same build served on the login subdomain only shows /login and sends the user back to the dashboard afterwards.
 *    The session cookie must be shared across subdomains (API COOKIE_DOMAIN=.lunjavillage.com).
 */

const trimSlashes = (value: string): string => value.replace(/\/+$/, '');

export const LOGIN_PORTAL_URL = trimSlashes((import.meta.env.VITE_LOGIN_URL as string | undefined) ?? '');
export const DASHBOARD_URL = trimSlashes((import.meta.env.VITE_DASHBOARD_URL as string | undefined) ?? '');

export function isLoginPortalHost(): boolean {
  if (!LOGIN_PORTAL_URL) return false;
  try {
    return new URL(LOGIN_PORTAL_URL).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** True when the sign-in happens on a different origin than the current (dashboard) page. */
export function shouldUseLoginPortal(): boolean {
  return Boolean(LOGIN_PORTAL_URL) && !isLoginPortalHost();
}

export function loginPortalHref(returnToAbsolute: string): string {
  return `${LOGIN_PORTAL_URL}/login?returnTo=${encodeURIComponent(returnToAbsolute)}`;
}

/**
 * Validate a post-login destination against an allow-list (prevents open redirects): relative paths and absolute
 * URLs on the current origin, the login portal origin or the configured dashboard origin only.
 */
export function safeReturnTo(raw: string | null | undefined): string {
  const allowedOrigins = new Set<string>([window.location.origin]);
  for (const base of [LOGIN_PORTAL_URL, DASHBOARD_URL]) {
    if (!base) continue;
    try {
      allowedOrigins.add(new URL(base).origin);
    } catch {
      /* ignore malformed build env */
    }
  }
  const fallback = isLoginPortalHost() && DASHBOARD_URL ? `${DASHBOARD_URL}/` : '/';
  if (!raw) return fallback;
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\')) return raw;
  try {
    const parsed = new URL(raw);
    if (allowedOrigins.has(parsed.origin)) return parsed.toString();
  } catch {
    /* not a URL */
  }
  return fallback;
}

/** Navigate after sign-in: SPA navigation for same-origin targets, a full page load for another origin. */
export function goAfterLogin(raw: string | null | undefined, navigate: (to: string, opts?: { replace?: boolean }) => void): void {
  const target = safeReturnTo(raw);
  if (/^https?:\/\//i.test(target)) {
    window.location.assign(target);
  } else {
    navigate(target, { replace: true });
  }
}
