import type { APIRequestContext, Page } from '@playwright/test';

/** E2E runs against its own API/website/dashboard ports and its own database (never the dev/prod database). */
export const E2E_API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
export const E2E_WEBSITE_PORT = Number(process.env.E2E_WEBSITE_PORT ?? 5273);
export const E2E_DASHBOARD_PORT = Number(process.env.E2E_DASHBOARD_PORT ?? 5274);
export const API = `http://localhost:${E2E_API_PORT}/api/v1`;
export const DASHBOARD = `http://localhost:${E2E_DASHBOARD_PORT}`;
export const WEBSITE = `http://localhost:${E2E_WEBSITE_PORT}`;

/** Today's date (YYYY-MM-DD) in the property timezone. */
export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Unique synthetic guest email for each test run. */
export function uniqueEmail(prefix = 'e2e'): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
}

export interface PublicBookingResult {
  id: string;
  reference: string;
  publicToken: string;
  status: string;
  totalMinor: number;
}

/** Create a confirmed direct booking through the public API (fast setup for dashboard E2E flows). */
export async function createPublicBooking(
  request: APIRequestContext,
  opts: { checkIn: string; checkOut: string; adults?: number; children?: number; unitTypeSlug?: string; ratePlanCode?: string; email?: string; paymentMethod?: 'pay_at_property' | 'bank_transfer' },
): Promise<PublicBookingResult> {
  const unitTypesRes = await request.get(`${API}/public/unit-types`);
  const unitTypes = (await unitTypesRes.json()).data as { id: string; slug: string }[];
  const plansRes = await request.get(`${API}/public/rate-plans`);
  const plans = (await plansRes.json()).data as { id: string; code: string }[];
  const unitType = (opts.unitTypeSlug ? unitTypes.find((u) => u.slug === opts.unitTypeSlug) : unitTypes[0]) ?? unitTypes[0];
  const plan = (opts.ratePlanCode ? plans.find((p) => p.code === opts.ratePlanCode) : plans[0]) ?? plans[0];
  const email = opts.email ?? uniqueEmail();

  const holdRes = await request.post(`${API}/public/holds`, {
    data: {
      unitTypeId: unitType.id,
      ratePlanId: plan.id,
      checkIn: opts.checkIn,
      checkOut: opts.checkOut,
      adults: opts.adults ?? 2,
      children: opts.children ?? 0,
      guest: { firstName: 'E2E', lastName: 'Tester', email, phone: '+212600112233', country: 'MA', preferredLanguage: 'en' },
    },
  });
  if (holdRes.status() !== 201) throw new Error(`hold failed: ${holdRes.status()} ${await holdRes.text()}`);
  const hold = (await holdRes.json()).data as { token: string };

  const bookRes = await request.post(`${API}/public/bookings`, {
    data: { holdToken: hold.token, paymentMethod: opts.paymentMethod ?? 'pay_at_property', termsAccepted: true },
  });
  if (bookRes.status() !== 201) throw new Error(`booking failed: ${bookRes.status()} ${await bookRes.text()}`);
  const booking = (await bookRes.json()).data as { reference: string; publicToken: string; status: string; totalMinor: number };
  const lookup = await request.get(`${API}/public/bookings/${booking.publicToken}`);
  const detail = (await lookup.json()).data as { reference: string; publicToken: string; status: string };

  // Resolve internal id via the dashboard API using a GM session
  const loginRes = await request.post(`${API}/auth/login`, {
    headers: { origin: DASHBOARD },
    data: { email: 'gm@lunja.local', password: 'LunjaDemo!2026' },
  });
  const cookie = String(loginRes.headers()['set-cookie'] ?? '').split(';')[0];
  const listRes = await request.get(`${API}/reservations?search=${encodeURIComponent(booking.reference)}&pageSize=5`, { headers: { cookie, origin: DASHBOARD } });
  const list = (await listRes.json()).data as { id: string; reference: string }[];
  const found = list.find((r) => r.reference === booking.reference);

  return {
    id: found?.id ?? '',
    reference: detail.reference,
    publicToken: detail.publicToken,
    status: detail.status,
    totalMinor: booking.totalMinor,
    email,
  } as PublicBookingResult & { email: string };
}

/** Sign in to the dashboard through the real login form. */
export async function dashboardLogin(page: Page, email: string, password = 'LunjaDemo!2026'): Promise<void> {
  await page.goto(`${DASHBOARD}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
}
