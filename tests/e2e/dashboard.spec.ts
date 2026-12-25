import { test, expect, type Page } from '@playwright/test';
import { API, DASHBOARD, addDays, createPublicBooking, dashboardLogin, todayISO } from './helpers';

async function navTo(page: Page, path: string): Promise<void> {
  await page.locator('aside nav').getByRole('link').first().waitFor({ state: 'visible' });
  await page.goto(`${DASHBOARD}${path}`, { waitUntil: 'domcontentloaded' });
}

test.describe('staff dashboard (Lunja OS)', () => {
  test('GM signs in and every operational screen loads real data', async ({ page }) => {
    await dashboardLogin(page, 'gm@lunja.local');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByText('Occupancy today')).toBeVisible();
    await expect(page.getByText('Room revenue').first()).toBeVisible();

    const screens: { path: string; heading: string }[] = [
      { path: '/reservations', heading: 'Reservations' },
      { path: '/reservations/calendar', heading: 'Reservation calendar' },
      { path: '/frontdesk', heading: 'Front desk' },
      { path: '/housekeeping', heading: 'Housekeeping' },
      { path: '/maintenance', heading: 'Maintenance' },
      { path: '/inventory', heading: 'Inventory' },
      { path: '/rates', heading: 'Rates & offers' },
      { path: '/guests', heading: 'Guests' },
      { path: '/finance', heading: 'Finance' },
      { path: '/distribution', heading: 'Distribution' },
      { path: '/allocation', heading: 'Allocation' },
      { path: '/reports', heading: 'Reports' },
      { path: '/contact-messages', heading: 'Website enquiries' },
      { path: '/settings', heading: 'Settings' },
    ];
    for (const s of screens) {
      await navTo(page, s.path);
      await expect(page.getByRole('heading', { level: 1, name: s.heading })).toBeVisible({ timeout: 12_000 });
      await expect(page.getByText('No access', { exact: true })).toHaveCount(0);
      // No generic error card on the page
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
    }

    // Reservations table carries seeded data and opens a detail page
    await navTo(page, '/reservations');
    const firstRow = page.locator('tbody tr').first();
    await expect(firstRow).toBeVisible({ timeout: 12_000 });
    await firstRow.click();
    await expect(page).toHaveURL(/\/reservations\/[0-9a-f-]{36}$/);
    await expect(page.getByText('Price breakdown')).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText('Status timeline')).toBeVisible();

    // Rates calendar tab renders day cells with prices
    await navTo(page, '/rates?tab=calendar');
    await expect(page.getByRole('button', { name: /Bulk edit range/ })).toBeVisible({ timeout: 12_000 });
    await expect(page.locator('button:has-text("MAD")').first()).toBeVisible();

    // Reports show KPIs and definitions
    await navTo(page, '/reports');
    await expect(page.getByText('Metric definitions')).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText('Revenue by channel').first()).toBeVisible();

    // Distribution is honest about connectivity: manual import for every OTA, partner-only APIs not live by default
    await navTo(page, '/distribution');
    await expect(page.getByText('Manual import works for every OTA.').first()).toBeVisible();
    await expect(page.getByText('Mock connector').first()).toBeVisible();
    await expect(page.getByText('Pending approval').first()).toBeVisible();
  });

  test('front desk checks in and checks out an arriving booking; housekeeping gets the departure task', async ({ page, request, browser }) => {
    const today = todayISO();
    const booking = await createPublicBooking(request, { checkIn: today, checkOut: addDays(today, 1) });

    await dashboardLogin(page, 'frontdesk@lunja.local');
    await navTo(page, '/frontdesk');
    await expect(page.getByRole('heading', { level: 1, name: 'Front desk' })).toBeVisible();

    // Arrivals tab: find our booking row and check it in
    const row = page.locator('tr').filter({ hasText: booking.reference }).first();
    await expect(row).toBeVisible({ timeout: 12_000 });
    await row.getByRole('button', { name: 'Check in' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Check in guest')).toBeVisible();
    await dialog.locator('input[type="checkbox"]').check();
    await dialog.getByRole('button', { name: 'Check in' }).click();
    await expect(page.getByText(`Checked in — ${booking.reference}`)).toBeVisible({ timeout: 12_000 });

    // In-house tab: check the guest out
    await page.getByRole('tab', { name: /In-house/ }).click();
    const inHouseRow = page.locator('tr').filter({ hasText: booking.reference }).first();
    await expect(inHouseRow).toBeVisible({ timeout: 12_000 });
    await inHouseRow.getByRole('button', { name: 'Check out' }).click();
    const outDialog = page.getByRole('dialog');
    await expect(outDialog.getByText('Check out guest')).toBeVisible();
    await outDialog.getByRole('button', { name: 'Check out' }).click();
    await expect(page.getByText(`Checked out — ${booking.reference}`)).toBeVisible({ timeout: 12_000 });

    // Verify via the public API that the booking is now checked out
    await expect
      .poll(async () => {
        const res = await request.get(`${API}/public/bookings/${booking.publicToken}`);
        return (await res.json()).data.status as string;
      }, { timeout: 10_000 })
      .toBe('checked_out');

    // Housekeeping supervisor (fresh session) sees the departure cleaning task created by check-out
    const hkCtx = await browser.newContext({ baseURL: DASHBOARD, viewport: { width: 1440, height: 900 } });
    const hkPage = await hkCtx.newPage();
    await dashboardLogin(hkPage, 'housekeeping@lunja.local');
    await navTo(hkPage, '/housekeeping');
    await expect(hkPage.getByRole('heading', { level: 1, name: 'Housekeeping' })).toBeVisible();
    await expect(hkPage.getByText('Departure clean').first()).toBeVisible({ timeout: 12_000 });
    await hkCtx.close();
  });

  test('distribution: mock sync succeeds and non-mock channels stay blocked', async ({ page }) => {
    await dashboardLogin(page, 'integrations@lunja.local');
    await navTo(page, '/distribution');
    const mockCard = page.locator('div.card').filter({ hasText: 'Mock OTA (test connector)' }).first();
    await expect(mockCard).toBeVisible({ timeout: 12_000 });
    await mockCard.getByRole('button', { name: /Sync now/ }).click();
    await expect(page.getByText(/sync simulated/i).first()).toBeVisible({ timeout: 12_000 });

    // Simulate inbound booking through the UI
    await mockCard.getByRole('button', { name: /Simulate inbound booking/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Simulate inbound booking (mock OTA)')).toBeVisible();
    const checkIn = addDays(todayISO(), 20);
    const checkOut = addDays(todayISO(), 22);
    await dialog.locator('input[type="date"]').nth(0).fill(checkIn);
    await dialog.locator('input[type="date"]').nth(1).fill(checkOut);
    // Text inputs in DOM order: external reference (optional), first name, last name, e-mail, phone
    const textInputs = dialog.locator('input:not([type="date"]):not([type="number"]):not([type="checkbox"])');
    await textInputs.nth(1).fill('Mock');
    await textInputs.nth(2).fill('Guest');
    await textInputs.nth(3).fill(`mock.e2e.${Date.now()}@example.test`);
    await dialog.getByRole('button', { name: /Import mock booking/ }).click();
    await expect(page.getByText(/Mock booking imported|Duplicate ignored/).first()).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Outbound webhooks tab: seeded n8n endpoint, delivery log and test-event action
    await page.getByRole('tab', { name: /Webhooks/ }).click();
    await expect(page.getByText('Outbound endpoints')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('n8n — booking automation').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('localhost:5678/webhook/lunja-booking').first()).toBeVisible();
    await expect(page.getByText('Delivery log')).toBeVisible();
    // the mock inbound booking above emitted a reservation.created delivery (queued or already delivered)
    await expect(page.getByText('reservation.created').first()).toBeVisible({ timeout: 12_000 });
  });

  test('Booking.com manual import: sample CSV → preview → import → reservation visible', async ({ page }) => {
    await dashboardLogin(page, 'reservations@lunja.local');
    await navTo(page, '/distribution?tab=imports');
    await expect(page.getByRole('heading', { level: 1, name: 'Distribution' })).toBeVisible();

    // Channels tab offers the manual import entry point for Booking.com
    await page.getByRole('tab', { name: /Channels & health/ }).click();
    const bookingCard = page.locator('div.card').filter({ hasText: 'Booking.com' }).first();
    await expect(bookingCard.getByRole('button', { name: /Import Booking.com reservations/ })).toBeVisible({ timeout: 12_000 });
    await bookingCard.getByRole('button', { name: /Import Booking.com reservations/ }).click();
    await expect(page.getByText('1 · Load the Booking.com reservations CSV')).toBeVisible();

    // Load the built-in sample (3 unique test bookings, dates +45..+61 days)
    await page.getByRole('button', { name: /Load sample CSV/ }).click();
    await expect(page.getByText('3 new').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Detected delimiter')).toBeVisible();
    await expect(page.getByRole('button', { name: /Import 3 reservations/ })).toBeVisible();

    await page.getByRole('button', { name: /Import 3 reservations/ }).click();
    await expect(page.getByText('Import result')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('3 imported').first()).toBeVisible();
    const importedLink = page.locator('table a[href^="/reservations/"]').first();
    await expect(importedLink).toBeVisible();
    const reference = (await importedLink.innerText()).trim();
    expect(reference).toMatch(/^LJ-\d{4}-\d{6}$/);

    // Open the imported reservation: detail page shows pricing, folio and the Booking.com channel
    await importedLink.click();
    await expect(page.getByText('Price breakdown')).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText(reference).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Stay', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Folio', exact: true })).toBeVisible();
    const body = await page.locator('body').innerText();
    expect(body).toContain('Booking.com');
    expect(body).toContain('Imported from Booking.com report');
  });

  test('allocation (Model B): set a pool plan, get a critical suggestion, propose → approve a transfer, revert to shared', async ({ page }) => {
    await dashboardLogin(page, 'reservations@lunja.local');
    await navTo(page, '/allocation');
    await expect(page.getByRole('heading', { level: 1, name: 'Allocation' })).toBeVisible();
    await expect(page.getByText('How pools work.')).toBeVisible();
    // a fresh far-future date range (random offset, outside the seeded window) so every run is independent
    const planFrom = addDays(todayISO(), 150 + Math.floor(Math.random() * 35));
    const planTo = addDays(planFrom, 2);

    const firstType = await page.evaluate(async () => {
      const r = await fetch('/api/v1/allocations/board');
      const j = await r.json();
      const t = j.data.days[0].types[0];
      return { id: t.unitTypeId as string, code: t.unitTypeCode as string };
    });

    // ── 1. Create the allocation plan: direct pool 1, Booking.com pool 1 (unallocated remains) ──
    await page.getByRole('button', { name: 'Edit plan' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Edit allocation plan' })).toBeVisible();
    await dialog.locator('#plan-unit-type').selectOption(firstType.id);
    await dialog.locator('#plan-from').fill(planFrom);
    await dialog.locator('#plan-to').fill(planTo);
    await dialog.locator('#pool-website').fill('1');
    await dialog.locator('#pool-booking_com').fill('1');
    await expect(dialog.getByText('Total allocated:').locator('strong')).toHaveText('2');
    await dialog.getByRole('button', { name: 'Save plan' }).click();
    await expect(page.getByText('Allocation plan saved')).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toHaveCount(0);

    // Board jumps to the plan start date and shows the allocated pools for the category
    const categoryCard = page.locator('div.rounded-xl.border').filter({ hasText: firstType.code }).first();
    await expect(categoryCard.getByText('Allocated mode', { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(categoryCard.getByText('Direct website + front desk')).toBeVisible();
    const directRow = categoryCard.locator('tr').filter({ hasText: 'Direct website + front desk' }).first();
    await expect(directRow.locator('td').nth(1)).toHaveText('1'); // allocated 1
    await expect(directRow.getByText('Normal', { exact: true })).toBeVisible();

    // ── 2. Consume the direct pool with a real booking → 100% critical → suggestion ──
    const booked = await page.evaluate(
      async ({ unitTypeId, checkIn, checkOut }) => {
        const plansRes = await fetch('/api/v1/rates/plans');
        const plans = (await plansRes.json()).data as { id: string; code: string }[];
        const plan = plans.find((p) => p.code === 'flex') ?? plans[0];
        const res = await fetch('/api/v1/reservations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guest: { firstName: 'E2E', lastName: 'Pool', email: `e2e.pool.${Date.now()}@example.test`, preferredLanguage: 'en', marketingConsent: false },
            unitTypeId,
            ratePlanId: plan.id,
            checkIn,
            checkOut,
            adults: 2,
            children: 0,
            rooms: 1,
            channelCode: 'website',
          }),
        });
        return { status: res.status, text: await res.text() };
      },
      { unitTypeId: firstType.id, checkIn: planFrom, checkOut: planTo },
    );
    expect(booked.status, booked.text).toBe(201);

    await page.getByRole('button', { name: 'Refresh' }).click();
    const suggestions = page.locator('section, div').filter({ hasText: 'Transfer suggestions (next 7 days)' }).last();
    void suggestions;
    await expect(page.getByText('Critical', { exact: true }).first()).toBeVisible({ timeout: 12_000 });
    const suggestionList = page.locator('ul.divide-y > li').filter({ hasText: 'Direct website + front desk' }).first();
    await expect(suggestionList).toBeVisible({ timeout: 12_000 });
    await expect(suggestionList).toContainText('Booking.com');
    await expect(suggestionList).toContainText('move 1 unit(s)');

    // ── 3. Propose the transfer from the suggestion → pending approval ──
    await suggestionList.getByRole('button', { name: 'Propose transfer' }).click();
    await expect(page.getByText('Transfer proposed')).toBeVisible({ timeout: 15_000 });
    const transferRow = page.locator('tbody tr').filter({ hasText: 'Awaiting approval' }).first();
    await expect(transferRow).toBeVisible({ timeout: 12_000 });
    await expect(transferRow).toContainText('Direct website + front desk');
    await expect(transferRow).toContainText('Booking.com');

    // ── 4. Approve the transfer → both pools updated atomically ──
    await transferRow.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = page.getByRole('dialog').filter({ hasText: 'Approve allocation transfer' });
    await expect(approveDialog).toBeVisible();
    await expect(approveDialog.locator('input[type="number"]')).toHaveValue('1');
    await approveDialog.getByRole('button', { name: 'Approve & apply' }).click();
    await expect(page.getByText('Transfer applied')).toBeVisible({ timeout: 15_000 });
    const appliedRow = page.locator('tbody tr').filter({ hasText: 'Applied' }).first();
    await expect(appliedRow).toBeVisible({ timeout: 12_000 });
    await expect(appliedRow).toContainText(/Applied by /);

    // Board refreshed: direct pool now 2 allocated with 1 consumed → 1/2 used, Booking.com 0 allocated
    await expect(categoryCard.getByText('1/2 used').first()).toBeVisible({ timeout: 12_000 });
    const afterRow = categoryCard.locator('tr').filter({ hasText: 'Direct website + front desk' }).first();
    await expect(afterRow.locator('td').nth(1)).toHaveText('2');
    const bcRow = categoryCard.locator('tr').filter({ hasText: 'Booking.com' }).first();
    await expect(bcRow.locator('td').nth(1)).toHaveText('0');

    // ── 5. Revert the range to shared inventory (cleanup) ──
    await page.getByRole('button', { name: 'Edit plan' }).click();
    const revertDialog = page.getByRole('dialog');
    await revertDialog.locator('#plan-unit-type').selectOption(firstType.id);
    await revertDialog.getByRole('button', { name: 'Switch range back to shared inventory' }).click();
    await revertDialog.getByRole('button', { name: 'Confirm: revert to shared inventory' }).click();
    await expect(page.getByText('Reverted to shared inventory')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('div.rounded-xl.border').filter({ hasText: firstType.code }).first().getByText('Shared inventory', { exact: true }).first()).toBeVisible({ timeout: 12_000 });
  });

  test('Booking.com email tracking: confirmation email imported, cancellation email cancels the booking', async ({ page }) => {
    await dashboardLogin(page, 'reservations@lunja.local');
    await navTo(page, '/distribution?tab=imports');
    await expect(page.getByRole('heading', { level: 1, name: 'Distribution' })).toBeVisible();

    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const enDate = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      return `${d} ${months[m - 1]} ${y}`;
    };
    const bookingNumber = String(9100000000 + Math.floor(Math.random() * 80000000));
    const checkIn = addDays(todayISO(), 120);
    const checkOut = addDays(checkIn, 3);
    const panel = page.locator('section, div').filter({ hasText: 'Or track an email from Booking.com' }).last();
    await expect(page.getByRole('heading', { name: 'Or track an email from Booking.com' })).toBeVisible({ timeout: 12_000 });

    // 1. Paste a Booking.com confirmation email and analyse it
    const confirmEmail = [
      'From: Booking.com <noreply@booking.com>',
      'Subject: New booking confirmed - Lunja Village',
      'Message-ID: <e2e-confirm-' + bookingNumber + '@booking.com>',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Hello,',
      '',
      'You have a new booking at Lunja Village.',
      '',
      `Booking number: ${bookingNumber}`,
      'Guest name: Email Tracker',
      `Check-in: ${enDate(checkIn)}`,
      `Check-out: ${enDate(checkOut)}`,
      'Room type: Bungalow-Garden View',
      'Rate plan: Breakfast included',
      'Rooms: 1',
      'Adults: 2',
      'Children: 0',
      'Total price: MAD 4,100.00',
    ].join('\n');
    const textarea = page.getByLabel('Booking.com email source');
    await textarea.fill(confirmEmail);
    await page.getByRole('button', { name: 'Analyse email' }).click();
    await expect(page.getByText('Ready to import').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`#${bookingNumber}`).first()).toBeVisible();
    await expect(page.getByText('Email Tracker').first()).toBeVisible();
    await expect(page.getByText(/Garden.view bungalow/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Import this booking' }).click();
    await expect(page.getByText('Booking imported', { exact: true })).toBeVisible({ timeout: 20_000 });
    const refLink = page.locator('a[href^="/reservations/"]').filter({ hasText: /^LJ-\d{4}-\d{6}$/ }).first();
    await expect(refLink).toBeVisible({ timeout: 12_000 });
    const reference = (await refLink.innerText()).trim();
    void panel;

    // 2. Paste the cancellation email for the same Booking.com booking number
    const cancelEmail = [
      'From: Booking.com <noreply@booking.com>',
      'Subject: Cancellation of booking ' + bookingNumber,
      'Message-ID: <e2e-cancel-' + bookingNumber + '@booking.com>',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Hello,',
      '',
      `Booking number: ${bookingNumber}`,
      'Guest name: Email Tracker',
      'The guest cancelled this booking. The cancellation policy applies.',
    ].join('\n');
    await textarea.fill(cancelEmail);
    await page.getByRole('button', { name: 'Analyse email' }).click();
    await expect(page.getByText(new RegExp('cancel reservation ' + reference + ' \\(confirmed\\)'))).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Apply cancellation' }).click();
    await expect(page.getByText('Cancellation applied', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/inventory released/).first()).toBeVisible();

    // 3. The reservation detail shows the cancelled state and the Booking.com email trail in the log
    await refLink.click();
    await expect(page.getByText('Price breakdown')).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText('Cancelled').first()).toBeVisible();
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toContain(bookingNumber);
    expect(bodyText).toContain('Booking.com');
  });

  test('Expedia manual import: channel selector, sample CSV, 3 reservations created under the Expedia channel', async ({ page }) => {
    await dashboardLogin(page, 'reservations@lunja.local');
    await navTo(page, '/distribution?tab=imports&channel=expedia');
    await expect(page.getByText('Expedia manual mode.').first()).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('heading', { name: /Load the Expedia reservations CSV/ })).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('heading', { name: 'Or track an email from Expedia' })).toBeVisible();

    // Channel switcher is present and Expedia is the active selection (came from the channel card link)
    await page.getByRole('button', { name: 'Booking.com', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Load the Booking.com reservations CSV/ })).toBeVisible();
    await page.getByRole('button', { name: 'Expedia', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Load the Expedia reservations CSV/ })).toBeVisible();

    await page.getByRole('button', { name: /Load sample CSV/ }).click();
    await expect(page.getByText('3 new').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Import 3 reservations/ })).toBeVisible();
    await page.getByRole('button', { name: /Import 3 reservations/ }).click();
    await expect(page.getByText('Import result')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('3 imported').first()).toBeVisible();

    const firstLink = page.locator('table a[href^="/reservations/"]').first();
    await expect(firstLink).toBeVisible();
    await firstLink.click();
    await expect(page.getByText('Price breakdown')).toBeVisible({ timeout: 12_000 });
    const body = await page.locator('body').innerText();
    expect(body).toContain('Expedia');
    expect(body).toContain('Imported from Expedia report');
  });

  test('Airbnb manual import: selector warns the channel is not connected live, sample CSV previews for every OTA', async ({ page }) => {
    await dashboardLogin(page, 'reservations@lunja.local');
    await navTo(page, '/distribution?tab=imports&channel=airbnb');
    await expect(page.getByText('Airbnb manual mode.').first()).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText('Airbnb is not connected live').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Load the Airbnb reservations CSV/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Or track an email from Airbnb' })).toBeVisible();

    // All six OTA channels are selectable in the imports tab
    for (const label of ['Booking.com', 'Expedia', 'Airbnb', 'Agoda', 'Accor (C477)', 'Yanolja / eZee (legacy)']) {
      await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    }

    await page.getByRole('button', { name: /Load sample CSV/ }).click();
    await expect(page.getByText('3 new').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Import 3 reservations/ })).toBeVisible();
    // Confirmation code label is channel-aware for Airbnb
    await expect(page.getByText('Confirmation code').first()).toBeVisible();

    // Switching channel via the selector updates the URL and warnings (Agoda is not connected live either)
    await page.getByRole('button', { name: 'Agoda', exact: true }).click();
    await expect(page).toHaveURL(/channel=agoda/);
    await expect(page.getByText('Agoda manual mode.').first()).toBeVisible();
    await expect(page.getByText('Agoda is not connected live').first()).toBeVisible();
  });

  test('guide: skippable tutorial highlights pages; assistant answers how-to questions, shows where features live and speaks FR/AR', async ({ page }) => {
    await dashboardLogin(page, 'gm@lunja.local');
    await navTo(page, '/');

    // Tutorial opens from the bottom-right dock, highlights the page and can be skipped.
    await page.locator('[data-guide="tutorial-button"]').click();
    const tour = page.locator('[data-guide="tour"]');
    await expect(tour).toBeVisible();
    await expect(tour.getByText('Welcome to Lunja OS')).toBeVisible();
    await expect(tour.getByText('Step 1 of 13')).toBeVisible();
    await tour.getByRole('button', { name: 'Next' }).click();
    await expect(tour.getByText('Step 2 of 13')).toBeVisible();
    await expect(tour.getByRole('heading', { name: 'Navigation' })).toBeVisible();
    await tour.getByRole('button', { name: 'Skip tour' }).click();
    await expect(tour).toHaveCount(0);

    // Reopen: stepping through navigates to the matching page and highlights it.
    await page.locator('[data-guide="tutorial-button"]').click();
    for (let i = 0; i < 4; i++) await tour.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(/\/reservations$/);
    await expect(tour.getByRole('heading', { name: 'Reservations & booking flow' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);

    // Assistant: offline manual answer + “Show me” navigates and opens the highlight card.
    await page.locator('[data-guide="ask-button"]').click();
    const chat = page.locator('[data-guide="chat"]');
    await expect(chat).toBeVisible();
    await expect(chat.getByText('How-to guide · no access to your data')).toBeVisible();
    await chat.getByRole('textbox').fill('How do I import Booking.com reservations?');
    await chat.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(chat.getByText('Channel imports — CSV & email').first()).toBeVisible();
    await expect(chat.getByText(/Choose CSV file/).first()).toBeVisible();
    await chat.getByRole('button', { name: 'Show me' }).click();
    const highlight = page.locator('[data-guide="highlight"]');
    await expect(highlight).toBeVisible({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/distribution\?tab=imports/);
    await expect(highlight.getByText('Channel imports — CSV & email')).toBeVisible();
    await highlight.getByRole('button', { name: 'Got it' }).click();
    await expect(highlight).toHaveCount(0);

    // Language support: French answer, then Arabic RTL.
    await page.locator('[data-guide="ask-button"]').click();
    await chat.locator('header select').selectOption('fr');
    await expect(chat.getByText('Assistant Helper').first()).toBeVisible();
    await chat.getByRole('textbox').fill('comment faire le check-in ?');
    await chat.getByRole('button', { name: 'Envoyer', exact: true }).click();
    await expect(chat.getByText('Réception — arrivées, départs, déclarations').first()).toBeVisible();
    await chat.locator('header select').selectOption('ar');
    await expect(chat).toHaveAttribute('dir', 'rtl');
    await expect(chat.getByText('مساعد Helper').first()).toBeVisible();
    await expect(chat.getByRole('button', { name: 'إرسال', exact: true })).toBeVisible();
  });

  test('role-based access: housekeeper has a minimal nav and cannot open Finance', async ({ browser }) => {
    const hkCtx = await browser.newContext({ baseURL: DASHBOARD, viewport: { width: 1440, height: 900 } });
    const page = await hkCtx.newPage();
    await dashboardLogin(page, 'housekeeper@lunja.local');
    const nav = page.locator('aside nav').first();
    await expect(nav.getByRole('link', { name: 'Housekeeping' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Finance' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Guests' })).toHaveCount(0);

    await navTo(page, '/finance');
    await expect(page.getByText('No access').first()).toBeVisible({ timeout: 10_000 });
    await hkCtx.close();

    // Auditor can read the audit log but does not get the settings editor
    const auditorCtx = await browser.newContext({ baseURL: DASHBOARD, viewport: { width: 1440, height: 900 } });
    const auditorPage = await auditorCtx.newPage();
    await dashboardLogin(auditorPage, 'auditor@lunja.local');
    await navTo(auditorPage, '/settings?tab=audit');
    await expect(auditorPage.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(auditorPage.getByText('Audit log').first()).toBeVisible();
    await expect(auditorPage.getByRole('button', { name: 'Save settings' })).toHaveCount(0);
    await auditorCtx.close();
  });

  test('rejected logins show a generic error; signed-out visitors are redirected to /login', async ({ page }) => {
    await page.goto(`${DASHBOARD}/login`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', 'gm@lunja.local');
    await page.fill('input[type="password"]', 'definitely-wrong-password');
    await page.locator('button[type="submit"]').first().click();
    await expect(page.getByText(/That email and password combination is not correct/i).first()).toBeVisible({ timeout: 10_000 });

    await page.goto(`${DASHBOARD}/finance`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login$/);
  });
});
