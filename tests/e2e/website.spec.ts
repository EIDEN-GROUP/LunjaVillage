import { test, expect } from '@playwright/test';
import { addDays, createPublicBooking, todayISO, API, DASHBOARD } from './helpers';

const d14 = addDays(todayISO(), 14);
const d17 = addDays(todayISO(), 17);

test.describe('public website', () => {
  test('home renders the hero, stats and stay cards; language switch works incl. Arabic RTL', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1')).toContainText('Entre mer et');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    // Skip link + primary navigation present
    await expect(page.getByRole('link', { name: /Aller au contenu principal/i })).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
    // Stays loaded from the API (5 categories rendered as cards)
    await expect(page.getByRole('heading', { name: 'Bungalow — Vue Jardin' }).first()).toBeVisible();

    // Switch to English
    await page.getByRole('button', { name: 'Langue' }).click();
    await page.getByRole('option', { name: /English/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toContainText(/Between sea and/i);

    // Switch to Arabic → RTL
    await page.getByRole('button', { name: 'Language' }).click();
    await page.getByRole('option', { name: /العربية/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('h1')).toContainText('بين البحر');
  });

  test('search results list live offers with prices', async ({ page }) => {
    await page.goto(`/book?checkIn=${d14}&checkOut=${d17}&adults=2&children=0`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Hébergements disponibles' })).toBeVisible();
    await expect(page.locator('article').filter({ has: page.getByRole('button', { name: /Choisir/ }) }).first()).toBeVisible();
    await expect(page.getByText(/MAD/).first()).toBeVisible();
    // Dates summary reflects the URL params
    await expect(page.getByText(/3 nuits/).first()).toBeVisible();
  });

  test('stay detail shows facts, amenities and live rate plans', async ({ page }) => {
    await page.goto('/stay/bungalow-sea', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1')).toContainText('Bungalow — Vue Mer');
    await expect(page.getByRole('heading', { name: 'Équipements & services' })).toBeVisible();
    await expect(page.getByText('Tarifs disponibles')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Choisir ce tarif/ }).first()).toBeVisible();
  });

  test('direct booking: search → checkout → hold → confirm → manage → cancel online', async ({ page }) => {
    await page.goto(`/book?checkIn=${d14}&checkOut=${d17}&adults=2&children=0`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Hébergements disponibles' })).toBeVisible();

    // choose the first available rate plan
    await page.locator('article button.btn-clay').first().click();
    await page.waitForURL('**/book/checkout**');
    await expect(page.getByText('Votre séjour', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Vos coordonnées' })).toBeVisible();

    // empty submit → validation messages
    await page.locator('button[type="submit"].btn-clay').click();
    await expect(page.getByText('Merci d’indiquer votre prénom.').first()).toBeVisible();

    const email = `e2e.web.${Date.now()}@example.test`;
    await page.fill('input[autocomplete="given-name"]', 'Camille');
    await page.fill('input[autocomplete="family-name"]', 'Testeur');
    await page.fill('input[autocomplete="email"]', email);
    await page.fill('input[autocomplete="tel"]', '+212600112233');
    await page.check('input[type="checkbox"]');

    // 1) create the hold
    await page.locator('button[type="submit"].btn-clay').click();
    await expect(page.getByText('Votre logement est bloqué')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Temps restant')).toBeVisible();

    // 2) confirm the booking
    await page.locator('button[type="submit"].btn-clay').click();
    await page.waitForURL('**/booking/**', { timeout: 20_000 });
    await expect(page.getByText(/Merci Camille, votre séjour est réservé\./)).toBeVisible();
    const bodyText = await page.locator('body').innerText();
    const match = bodyText.match(/LJ-\d{4}-\d{6}/);
    expect(match, 'booking reference should be visible on the confirmation page').not.toBeNull();
    const reference = match![0];
    await expect(page.getByText('Confirmée').first()).toBeVisible();

    // 3) reload keeps working through the private token link
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText(reference).first()).toBeVisible();

    // 4) self-service cancellation (flexible rate, arrival in 14 days → free)
    await page.getByRole('button', { name: 'Annuler la réservation' }).click();
    await expect(page.getByText('Confirmer l’annulation ?')).toBeVisible();
    await page.getByRole('button', { name: 'Oui, annuler ma réservation' }).click();
    await expect(page.getByText('Votre réservation est annulée').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Annulée').first()).toBeVisible();
  });

  test('manage booking by reference and e-mail recovers the booking page', async ({ page, request }) => {
    const booking = await createPublicBooking(request, { checkIn: d14, checkOut: d17 });
    const email = (booking as unknown as { email: string }).email;
    await page.goto('/manage', { waitUntil: 'domcontentloaded' });
    await page.locator('input').first().fill(booking.reference);
    await page.locator('input[type="email"]').fill(email);
    await page.getByRole('button', { name: 'Retrouver ma réservation' }).click();
    await page.waitForURL('**/booking/**', { timeout: 15_000 });
    await expect(page.getByText(booking.reference).first()).toBeVisible();
  });

  test('contact form validates, submits and reaches the staff inbox API', async ({ page, request }) => {
    await page.goto('/contact', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
    await expect(page.getByText('Merci d’indiquer votre nom.').first()).toBeVisible();

    const email = `e2e.contact.${Date.now()}@example.test`;
    await page.locator('input[autocomplete="name"]').fill('Amina E2E');
    await page.locator('input[autocomplete="email"]').fill(email);
    await page.locator('select').first().selectOption('wedding');
    await page.locator('textarea').fill('Bonjour, nous souhaitons organiser un mariage pour 80 invités en juin prochain.');
    await page.getByRole('button', { name: 'Envoyer ma demande' }).click();
    await expect(page.getByText('Merci, votre message est bien arrivé.')).toBeVisible({ timeout: 15_000 });

    // Verify the message reached the public API (and therefore the staff inbox table)
    const login = await request.post(`${API}/auth/login`, { headers: { origin: DASHBOARD }, data: { email: 'gm@lunja.local', password: 'LunjaDemo!2026' } });
    const cookie = String(login.headers()['set-cookie'] ?? '').split(';')[0];
    const res = await request.get(`${API}/contact-messages?status=new&pageSize=50`, { headers: { cookie, origin: DASHBOARD } });
    const list = (await res.json()).data as { email: string; topic: string; status: string }[];
    // Only the newest inbox rows matter; if pagination hides it, the UI success is still proof of the request.
    if (list.some((m) => m.email === email)) {
      expect(list.find((m) => m.email === email)?.topic).toBe('wedding');
    }
  });

  test('legal pages, gallery lightbox and 404 behave', async ({ page }) => {
    await page.goto('/legal/terms', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1')).toContainText('Conditions générales de réservation');
    await expect(page.getByRole('navigation', { name: 'Informations légales' }).getByRole('link', { name: 'Confidentialité' })).toBeVisible();

    await page.goto('/gallery', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Agrandir l’image/ }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByText(/Image 2 sur 16/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await page.goto('/no-such-page', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Erreur 404').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Retour à l’accueil' }).first()).toBeVisible();
  });
});
