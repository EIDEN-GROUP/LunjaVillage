import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import {
  FIXTURE,
  call,
  closeTestApp,
  countRows,
  dayOffset,
  getTestApp,
  json,
  loginAs,
  resetTestDatabase,
} from './helpers.js';

let app: FastifyInstance;

const TYPE1 = FIXTURE.unitTypeId;
const TYPE2 = FIXTURE.unitTypeId2;
const FLEX = FIXTURE.rateFlexId;
const NONREF = FIXTURE.rateNonRefId;

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase({ units: 8, unitsType2: 4 });
});

afterAll(async () => {
  await closeTestApp();
});

describe('rates module', () => {
  it('manages rate plans and computes calendar cells with merge and reset semantics', async () => {
    const gm = await loginAs(app, 'gm');

    const list = await call(app, 'GET', '/api/v1/rates/plans', { as: gm });
    expect(list.statusCode).toBe(200);
    const plans = json(list).data;
    expect(plans.map((p: any) => p.code)).toEqual(['flex', 'nonref']);
    expect(plans[0].refundable).toBe(true);
    expect(plans[1].modifierPercent).toBe(-10);

    const createRes = await call(app, 'POST', '/api/v1/rates/plans', {
      as: gm,
      body: {
        code: 'bb_flex',
        nameFr: 'Petit déjeuner',
        nameEn: 'Breakfast flexible',
        nameAr: 'إفطار',
        descriptionEn: 'Includes breakfast',
        mealPlan: 'breakfast',
        modifierPercent: 15,
        adjustmentMinor: 0,
        refundable: true,
        cancellationHours: 72,
        penaltyPercent: 50,
        minStay: 2,
        active: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdPlan = json(createRes).data;
    expect(createdPlan.code).toBe('bb_flex');
    expect(createdPlan.mealPlan).toBe('breakfast');
    expect(createdPlan.sortOrder).toBe(3);

    const dupPlan = await call(app, 'POST', '/api/v1/rates/plans', {
      as: gm,
      body: { code: 'bb_flex', nameFr: 'Doublon', nameEn: 'Duplicate', nameAr: 'مكرر' },
    });
    expect(dupPlan.statusCode).toBe(409);
    expect(json(dupPlan).error.code).toBe('DUPLICATE');

    const patchPlan = await call(app, 'PATCH', `/api/v1/rates/plans/${createdPlan.id}`, {
      as: gm,
      body: { nameEn: 'Breakfast non-refundable', refundable: false, minStay: 3 },
    });
    expect(patchPlan.statusCode).toBe(200);
    expect(json(patchPlan).data.name.en).toBe('Breakfast non-refundable');
    expect(json(patchPlan).data.refundable).toBe(false);
    expect(json(patchPlan).data.minStay).toBe(3);
    expect(json(patchPlan).data.code).toBe('bb_flex');
    expect(await countRows('audit_events', `action = 'rate_plan.create'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'rate_plan.update'`)).toBe(1);

    const from = dayOffset(5);
    const to = dayOffset(8);
    const calRes = await call(
      app,
      'GET',
      `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=${FLEX}&from=${from}&to=${to}`,
      { as: gm },
    );
    expect(calRes.statusCode).toBe(200);
    const rows = json(calRes).data;
    expect(rows.length).toBe(1);
    expect(rows[0].unitTypeSlug).toBe('bungalow-garden');
    expect(rows[0].ratePlanCode).toBe('flex');
    expect(rows[0].baseRateMinor).toBe(100000);
    expect(rows[0].cells.length).toBe(4); // inclusive from..to
    expect(rows[0].cells[0]).toMatchObject({
      date: from,
      priceMinor: 100000,
      computedPriceMinor: 100000,
      isOverride: false,
      closed: false,
      minStay: null,
      maxStay: null,
      closedToArrival: false,
      closedToDeparture: false,
    });

    // Plan computed price uses modifier/adjustment: 100000 * 1.15 = 115000.
    const bbCal = await call(
      app,
      'GET',
      `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=${createdPlan.id}&from=${from}&to=${from}`,
      { as: gm },
    );
    expect(bbCal.statusCode).toBe(200);
    expect(json(bbCal).data[0].cells[0].computedPriceMinor).toBe(115000);

    // Set an override range.
    const setRes = await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        dateFrom: dayOffset(5),
        dateTo: dayOffset(6),
        priceMinor: 120000,
        minStay: 2,
        closedToArrival: true,
      },
    });
    expect(setRes.statusCode).toBe(200);
    expect(json(setRes).data.updated).toBe(2);

    const afterSet = json(
      await call(app, 'GET', `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=${FLEX}&from=${dayOffset(5)}&to=${dayOffset(7)}`, {
        as: gm,
      }),
    ).data[0].cells;
    expect(afterSet[0]).toMatchObject({
      date: dayOffset(5),
      priceMinor: 120000,
      computedPriceMinor: 100000,
      isOverride: true,
      minStay: 2,
      closedToArrival: true,
    });
    expect(afterSet[1].isOverride).toBe(true);
    expect(afterSet[1].priceMinor).toBe(120000);
    expect(afterSet[2].isOverride).toBe(false);
    expect(afterSet[2].priceMinor).toBe(100000);

    // Merge: closing one day keeps the existing price.
    const mergeRes = await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        dateFrom: dayOffset(6),
        dateTo: dayOffset(6),
        closed: true,
      },
    });
    expect(mergeRes.statusCode).toBe(200);
    const mergedCells = json(
      await call(app, 'GET', `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=${FLEX}&from=${dayOffset(5)}&to=${dayOffset(7)}`, {
        as: gm,
      }),
    ).data[0].cells;
    expect(mergedCells[1]).toMatchObject({ priceMinor: 120000, closed: true, isOverride: true, minStay: 2 });

    // Reset clears overrides.
    const resetRes = await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, dateFrom: dayOffset(5), dateTo: dayOffset(6), reset: true },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(json(resetRes).data.updated).toBe(2);
    const resetCells = json(
      await call(app, 'GET', `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=${FLEX}&from=${dayOffset(5)}&to=${dayOffset(7)}`, {
        as: gm,
      }),
    ).data[0].cells;
    expect(resetCells.every((c: any) => !c.isOverride && !c.closed && c.priceMinor === 100000)).toBe(true);
    expect(await countRows('audit_events', `action = 'rate_calendar.update'`)).toBe(3);

    // Validation & not-found cases.
    const tooLong = await call(
      app,
      'GET',
      `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=${FLEX}&from=${dayOffset(0)}&to=${dayOffset(70)}`,
      { as: gm },
    );
    expect(tooLong.statusCode).toBe(422);
    const badPlan = await call(
      app,
      'GET',
      `/api/v1/rates/calendar?unitTypeId=${TYPE1}&ratePlanId=20000000-0000-4000-8000-000000000999&from=${from}&to=${to}`,
      { as: gm },
    );
    expect(badPlan.statusCode).toBe(404);

    const oldTable = await query(`SELECT count(*)::int AS n FROM rate_calendar`);
    expect(oldTable.rows[0].n).toBe(0);

    // Auditor has rates:read but not rates:write.
    const auditor = await loginAs(app, 'auditor');
    const audRead = await call(app, 'GET', '/api/v1/rates/plans', { as: auditor });
    expect(audRead.statusCode).toBe(200);
    const audWrite = await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: auditor,
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, dateFrom: from, dateTo: to, reset: true },
    });
    expect(audWrite.statusCode).toBe(403);
  });

  it('enforces min_stay, closed, closed_to_arrival and closed_to_departure restrictions in quote and availability', async () => {
    const gm = await loginAs(app, 'gm');

    // Min stay 3 on night dayOffset(5).
    await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        dateFrom: dayOffset(5),
        dateTo: dayOffset(5),
        priceMinor: 100000,
        minStay: 3,
      },
    });
    const shortQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(5), checkOut: dayOffset(7), adults: 2 },
    });
    expect(shortQuote.statusCode).toBe(409);
    expect(json(shortQuote).error.code).toBe('RESTRICTION_FAILED');
    expect(json(shortQuote).error.details.reason).toBe('min_stay');

    const okQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(5), checkOut: dayOffset(8), adults: 2 },
    });
    expect(okQuote.statusCode).toBe(200);
    expect(json(okQuote).data.nights).toBe(3);

    const availMinStay = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(5)}&check_out=${dayOffset(7)}&adults=2`,
    );
    const gardenMin = json(availMinStay).data.offers.find((o: any) => o.unitTypeId === TYPE1);
    const flexOffer = gardenMin.plans.find((p: any) => p.ratePlanId === FLEX);
    expect(flexOffer.available).toBe(false);
    expect(flexOffer.reason).toMatch(/minimum stay/i);
    expect(flexOffer.totalMinor).toBeNull();
    expect(flexOffer.nightlyMinor).toEqual([]);
    const nonrefOffer = gardenMin.plans.find((p: any) => p.ratePlanId === NONREF);
    expect(nonrefOffer.available).toBe(true);
    expect(gardenMin.available).toBe(true);
    expect(gardenMin.bestTotalMinor).toBe(nonrefOffer.totalMinor);

    // Closed night dayOffset(8).
    await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, dateFrom: dayOffset(8), dateTo: dayOffset(8), closed: true },
    });
    const closedQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(8), checkOut: dayOffset(10), adults: 2 },
    });
    expect(closedQuote.statusCode).toBe(409);
    expect(json(closedQuote).error.details.reason).toBe('closed');

    const availClosed = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(8)}&check_out=${dayOffset(10)}&adults=2`,
    );
    const closedOffer = json(availClosed)
      .data.offers.find((o: any) => o.unitTypeId === TYPE1)
      .plans.find((p: any) => p.ratePlanId === FLEX);
    expect(closedOffer.available).toBe(false);
    expect(closedOffer.reason).toMatch(/closed/i);

    // Closed to arrival on dayOffset(10).
    await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        dateFrom: dayOffset(10),
        dateTo: dayOffset(10),
        priceMinor: 100000,
        closedToArrival: true,
      },
    });
    const ctaQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(10), checkOut: dayOffset(12), adults: 2 },
    });
    expect(ctaQuote.statusCode).toBe(409);
    expect(json(ctaQuote).error.details.reason).toBe('closed_to_arrival');

    // Closed to departure on dayOffset(12).
    await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        dateFrom: dayOffset(12),
        dateTo: dayOffset(12),
        priceMinor: 100000,
        closedToDeparture: true,
      },
    });
    const ctdQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(11), checkOut: dayOffset(13), adults: 2 },
    });
    expect(ctdQuote.statusCode).toBe(409);
    expect(json(ctdQuote).error.details.reason).toBe('closed_to_departure');

    // Occupancy limit → 422 OCCUPANCY_EXCEEDED in quote and unavailable reason in availability.
    const occQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(15), checkOut: dayOffset(17), adults: 5, children: 0 },
    });
    expect(occQuote.statusCode).toBe(422);
    expect(json(occQuote).error.code).toBe('OCCUPANCY_EXCEEDED');
    const availOcc = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(15)}&check_out=${dayOffset(17)}&adults=5`,
    );
    const occOffer = json(availOcc)
      .data.offers.find((o: any) => o.unitTypeId === TYPE1)
      .plans[0];
    expect(occOffer.available).toBe(false);
    expect(occOffer.reason).toMatch(/up to 4 guests/i);

    // Check-out before check-in is rejected.
    const badRange = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(7)}&check_out=${dayOffset(6)}&adults=2`,
    );
    expect(badRange.statusCode).toBe(422);

    // Past date enforcement in quote (window).
    const pastQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(-1), checkOut: dayOffset(1), adults: 2 },
    });
    expect(pastQuote.statusCode).toBe(409);
    expect(json(pastQuote).error.details.reason).toBe('in_past');
  });

  it('manages promotions and applies promo codes in quote, availability and booking', async () => {
    const gm = await loginAs(app, 'gm');

    const createRes = await call(app, 'POST', '/api/v1/promotions', {
      as: gm,
      body: {
        code: 'save10',
        name: 'Summer 10%',
        description: 'Ten percent off',
        discountType: 'percent',
        discountValue: 10,
        minNights: 1,
        maxUses: 1,
        active: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const promo = json(createRes).data;
    expect(promo.code).toBe('SAVE10');
    expect(promo.usedCount).toBe(0);
    expect(promo.maxUses).toBe(1);
    expect(promo.validFrom).toBeNull();
    expect(promo.validTo).toBeNull();

    const tooMuch = await call(app, 'POST', '/api/v1/promotions', {
      as: gm,
      body: { code: 'bad', name: 'Bad percent', discountType: 'percent', discountValue: 150 },
    });
    expect(tooMuch.statusCode).toBe(422);
    expect(json(tooMuch).error.code).toBe('VALIDATION_ERROR');

    const dup = await call(app, 'POST', '/api/v1/promotions', {
      as: gm,
      body: { code: 'SAVE10', name: 'Duplicate', discountType: 'fixed', discountValue: 5000 },
    });
    expect(dup.statusCode).toBe(409);
    expect(json(dup).error.code).toBe('DUPLICATE');

    const patch = await call(app, 'PATCH', `/api/v1/promotions/${promo.id}`, {
      as: gm,
      body: { name: 'Summer Ten', discountValue: 10 },
    });
    expect(patch.statusCode).toBe(200);
    expect(json(patch).data.name).toBe('Summer Ten');
    expect(json(patch).data.code).toBe('SAVE10');
    expect(json(patch).data.active).toBe(true);

    const promoList = await call(app, 'GET', '/api/v1/promotions', { as: gm });
    expect(promoList.statusCode).toBe(200);
    expect(json(promoList).data.length).toBe(1);

    const checkIn = dayOffset(5);
    const checkOut = dayOffset(7);
    const quoteRes = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn, checkOut, adults: 2, promoCode: 'save10' },
    });
    expect(quoteRes.statusCode).toBe(200);
    const quote = json(quoteRes).data;
    expect(quote.promo).toEqual({ code: 'SAVE10', name: 'Summer Ten' });
    expect(quote.discountMinor).toBe(20000);
    // 200000 - 20000 = 180000; VAT 18000; tax 8800 → 206800
    expect(quote.totalMinor).toBe(206800);

    const badPromoQuote = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn, checkOut, adults: 2, promoCode: 'NOPE' },
    });
    expect(badPromoQuote.statusCode).toBe(422);
    expect(json(badPromoQuote).error.code).toBe('PROMO_INVALID');

    const availPromo = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${checkIn}&check_out=${checkOut}&adults=2&promo_code=SAVE10`,
    );
    const flexPromo = json(availPromo)
      .data.offers.find((o: any) => o.unitTypeId === TYPE1)
      .plans.find((p: any) => p.ratePlanId === FLEX);
    expect(flexPromo.totalMinor).toBe(206800);
    expect(flexPromo.discountMinor).toBe(20000);

    // Invalid promo code: availability retries without promo rather than failing.
    const availBadPromo = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${checkIn}&check_out=${checkOut}&adults=2&promo_code=NOTREAL`,
    );
    const flexNoPromo = json(availBadPromo)
      .data.offers.find((o: any) => o.unitTypeId === TYPE1)
      .plans.find((p: any) => p.ratePlanId === FLEX);
    expect(flexNoPromo.available).toBe(true);
    expect(flexNoPromo.totalMinor).toBe(228800);
    expect(flexNoPromo.discountMinor).toBe(0);

    // Hold + confirm with promo increments used_count once; replay does not double-increment.
    const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        checkIn,
        checkOut,
        adults: 2,
        children: 0,
        rooms: 1,
        promoCode: 'SAVE10',
        guest: { firstName: 'Promo', lastName: 'Guest', email: 'promo.guest@example.com', preferredLanguage: 'en' },
        idempotencyKey: 'promo-idem-key-1234',
      },
    });
    expect(holdRes.statusCode).toBe(201);
    const hold = json(holdRes).data;
    expect(hold.totalMinor).toBe(206800);
    expect(hold.promo).toEqual({ code: 'SAVE10', name: 'Summer Ten' });
    expect(hold.discountMinor).toBe(20000);

    const bookRes = await call(app, 'POST', '/api/v1/public/bookings', {
      body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true, idempotencyKey: 'promo-book-key-1234' },
    });
    expect(bookRes.statusCode).toBe(201);
    expect(json(bookRes).data.totalMinor).toBe(206800);
    expect(json(bookRes).data.promoCode).toBe('SAVE10');
    let used = await query(`SELECT used_count FROM promotions WHERE id = $1`, [promo.id]);
    expect(used.rows[0].used_count).toBe(1);

    // Replay via hold token / idempotency key does not increment again.
    const replay = await call(app, 'POST', '/api/v1/public/bookings', {
      body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true, idempotencyKey: 'promo-book-key-1234' },
    });
    expect(replay.statusCode).toBe(201);
    used = await query(`SELECT used_count FROM promotions WHERE id = $1`, [promo.id]);
    expect(used.rows[0].used_count).toBe(1);

    // maxUses reached → quote now invalid.
    const exhausted = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(12), checkOut: dayOffset(14), adults: 2, promoCode: 'SAVE10' },
    });
    expect(exhausted.statusCode).toBe(422);
    expect(json(exhausted).error.code).toBe('PROMO_INVALID');

    expect(await countRows('audit_events', `action = 'promotion.create'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'promotion.update'`)).toBe(1);
  });
});

describe('inventory module', () => {
  it('lists and updates unit types, units, zones and availability', async () => {
    const gm = await loginAs(app, 'gm');
    const today = dayOffset(0);

    const typesRes = await call(app, 'GET', '/api/v1/unit-types', { as: gm });
    expect(typesRes.statusCode).toBe(200);
    const types = json(typesRes).data;
    expect(types.length).toBe(2);
    const garden = types.find((t: any) => t.id === TYPE1);
    expect(garden).toMatchObject({
      code: 'BUNG-GDN',
      unitCount: 8,
      unitsTotal: 8,
      unitsActive: 8,
      unitsOutOfOrder: 0,
      unitsBlockedNow: 0,
      active: true,
      allocationMode: 'pooled',
    });
    expect(garden.name.en).toBe('Garden bungalow');
    expect(garden.amenities).toEqual(['air_conditioning']);

    const patchType = await call(app, 'PATCH', `/api/v1/unit-types/${TYPE1}`, {
      as: gm,
      body: { nameEn: 'Garden bungalow plus', baseRateMinor: 110000, extraAdultMinor: 5000, amenities: ['wifi', 'pool_access'] },
    });
    expect(patchType.statusCode).toBe(200);
    const updatedType = json(patchType).data;
    expect(updatedType.name.en).toBe('Garden bungalow plus');
    expect(updatedType.baseRateMinor).toBe(110000);
    expect(updatedType.extraAdultMinor).toBe(5000);
    expect(updatedType.amenities).toEqual(['wifi', 'pool_access']);
    expect(await countRows('audit_events', `action = 'unit_type.update'`)).toBe(1);

    const unitsRes = await call(app, 'GET', '/api/v1/units', { as: gm });
    expect(unitsRes.statusCode).toBe(200);
    const unitsJson = json(unitsRes);
    expect(unitsJson.meta.total).toBe(12);
    expect(unitsJson.data.length).toBe(12);
    const first = unitsJson.data[0];
    expect(first.code).toBe('B-G-001');
    expect(first.unitTypeCode).toBe('BUNG-GDN');
    expect(first.currentStay).toBeNull();
    expect(first.upcomingBlock).toBeNull();

    const filtered = json(await call(app, 'GET', `/api/v1/units?unitTypeId=${TYPE2}&search=B-P&page=1&pageSize=2`, { as: gm }));
    expect(filtered.meta.total).toBe(4);
    expect(filtered.data.length).toBe(2);
    expect(filtered.meta.pageSize).toBe(2);
    expect(filtered.data.every((u: any) => u.unitTypeId === TYPE2)).toBe(true);

    const unitId = first.id;
    const patchUnit = await call(app, 'PATCH', `/api/v1/units/${unitId}`, {
      as: gm,
      body: { status: 'maintenance', housekeepingStatus: 'dirty', notesInternal: 'AC leak', viewName: 'Garden', floor: 'Ground' },
    });
    expect(patchUnit.statusCode).toBe(200);
    const updatedUnit = json(patchUnit).data;
    expect(updatedUnit.status).toBe('maintenance');
    expect(updatedUnit.housekeepingStatus).toBe('dirty');
    expect(updatedUnit.notesInternal).toBe('AC leak');
    expect(updatedUnit.viewName).toBe('Garden');
    expect(updatedUnit.floor).toBe('Ground');
    expect(await countRows('audit_events', `action = 'unit.update'`)).toBe(1);

    const typesAfter = json(await call(app, 'GET', '/api/v1/unit-types', { as: gm })).data;
    const gardenAfter = typesAfter.find((t: any) => t.id === TYPE1);
    expect(gardenAfter.unitsActive).toBe(7);
    expect(gardenAfter.unitsOutOfOrder).toBe(1);
    expect(gardenAfter.unitCount).toBe(7);

    const zonesRes = await call(app, 'GET', '/api/v1/zones', { as: gm });
    expect(zonesRes.statusCode).toBe(200);
    expect(Array.isArray(json(zonesRes).data)).toBe(true);

    const availRes = await call(
      app,
      'GET',
      `/api/v1/availability?from=${dayOffset(1)}&to=${dayOffset(4)}`,
      { as: gm },
    );
    expect(availRes.statusCode).toBe(200);
    const avail = json(availRes).data;
    expect(avail.length).toBe(2);
    const gardenAvail = avail.find((a: any) => a.unitTypeId === TYPE1);
    expect(gardenAvail.code).toBe('BUNG-GDN');
    expect(gardenAvail.totalUnits).toBe(7);
    expect(gardenAvail.nights.length).toBe(3);
    expect(gardenAvail.nights[0]).toMatchObject({ date: dayOffset(1), sellable: 7, blocked: 0, booked: 0, held: 0, available: 7 });
    expect(gardenAvail.minAvailable).toBe(7);

    const singleAvail = await call(
      app,
      'GET',
      `/api/v1/availability?unitTypeId=${TYPE2}&from=${dayOffset(1)}&to=${dayOffset(4)}`,
      { as: gm },
    );
    expect(json(singleAvail).data.length).toBe(1);
    expect(json(singleAvail).data[0].unitTypeId).toBe(TYPE2);

    const rangeTooLong = await call(
      app,
      'GET',
      `/api/v1/availability?from=${dayOffset(0)}&to=${dayOffset(63)}`,
      { as: gm },
    );
    expect(rangeTooLong.statusCode).toBe(422);

    // Housekeeper cannot read inventory (housekeeping:read only).
    const housekeeper = await loginAs(app, 'housekeeper');
    const hk = await call(app, 'GET', '/api/v1/unit-types', { as: housekeeper });
    expect(hk.statusCode).toBe(403);
    expect(today).toBeTruthy();
  });

  it('blocks reduce availability and releasing a block restores it', async () => {
    await resetTestDatabase({ units: 1, unitsType2: 0 });
    const gm = await loginAs(app, 'gm');

    const blockRes = await call(app, 'POST', '/api/v1/blocks', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        startDate: dayOffset(5),
        endDate: dayOffset(7),
        kind: 'out_of_order',
        reason: 'Plumbing refurbishment',
      },
    });
    expect(blockRes.statusCode).toBe(201);
    const block = json(blockRes).data;
    expect(block.unitTypeId).toBe(TYPE1);
    expect(block.unitId).toBeNull();
    expect(block.startDate).toBe(dayOffset(5));
    expect(block.endDate).toBe(dayOffset(7));
    expect(block.kind).toBe('out_of_order');
    expect(block.source).toBe('dashboard');
    expect(block.unitTypeName.en).toBe('Garden bungalow');

    const availRes = await call(
      app,
      'GET',
      `/api/v1/availability?unitTypeId=${TYPE1}&from=${dayOffset(5)}&to=${dayOffset(8)}`,
      { as: gm },
    );
    const nights = json(availRes).data[0].nights;
    expect(nights[0]).toMatchObject({ date: dayOffset(5), sellable: 0, blocked: 1, available: 0 });
    expect(nights[1]).toMatchObject({ date: dayOffset(6), sellable: 0, blocked: 1, available: 0 });
    expect(nights[2]).toMatchObject({ date: dayOffset(7), sellable: 1, blocked: 0, available: 1 });

    const publicAvail = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(5)}&check_out=${dayOffset(7)}&adults=2`,
    );
    const garden = json(publicAvail).data.offers.find((o: any) => o.unitTypeId === TYPE1);
    expect(garden.available).toBe(false);
    expect(garden.remaining).toBe(0);
    expect(garden.plans.every((p: any) => !p.available && p.reason === 'Sold out for these dates')).toBe(true);

    const holdBlocked = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        checkIn: dayOffset(5),
        checkOut: dayOffset(7),
        adults: 2,
        guest: { firstName: 'Blocked', lastName: 'Guest', email: 'blocked@example.com', preferredLanguage: 'en' },
      },
    });
    expect(holdBlocked.statusCode).toBe(409);
    expect(json(holdBlocked).error.code).toBe('SOLD_OUT');

    const listRes = await call(app, 'GET', '/api/v1/blocks', { as: gm });
    expect(listRes.statusCode).toBe(200);
    expect(json(listRes).data.some((b: any) => b.id === block.id)).toBe(true);

    const delRes = await call(app, 'DELETE', `/api/v1/blocks/${block.id}`, { as: gm });
    expect(delRes.statusCode).toBe(200);
    expect(json(delRes).data).toEqual({ released: true });

    const availAfter = await call(
      app,
      'GET',
      `/api/v1/availability?unitTypeId=${TYPE1}&from=${dayOffset(5)}&to=${dayOffset(8)}`,
      { as: gm },
    );
    expect(json(availAfter).data[0].minAvailable).toBe(1);
    const holdAfter = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        checkIn: dayOffset(5),
        checkOut: dayOffset(7),
        adults: 2,
        guest: { firstName: 'Unblocked', lastName: 'Guest', email: 'unblocked@example.com', preferredLanguage: 'en' },
      },
    });
    expect(holdAfter.statusCode).toBe(201);

    expect(await countRows('audit_events', `action = 'block.create'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'block.delete'`)).toBe(1);
    const missingDelete = await call(app, 'DELETE', `/api/v1/blocks/${block.id}`, { as: gm });
    expect(missingDelete.statusCode).toBe(404);
  });

  it('a pool-level block reduces availability by one unit overall', async () => {
    const gm = await loginAs(app, 'gm');
    const blockRes = await call(app, 'POST', '/api/v1/blocks', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        startDate: dayOffset(5),
        endDate: dayOffset(7),
        kind: 'out_of_order',
        reason: 'Roof works',
      },
    });
    expect(blockRes.statusCode).toBe(201);
    const avail = json(
      await call(app, 'GET', `/api/v1/availability?unitTypeId=${TYPE1}&from=${dayOffset(5)}&to=${dayOffset(7)}`, { as: gm }),
    ).data[0];
    expect(avail.minAvailable).toBe(7);
    expect(avail.nights[0]).toMatchObject({ sellable: 7, blocked: 1, available: 7 });
    const publicAvail = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(5)}&check_out=${dayOffset(7)}&adults=2`,
    );
    expect(json(publicAvail).data.offers.find((o: any) => o.unitTypeId === TYPE1).remaining).toBe(7);
    // Past blocks are hidden by default but visible with includePast=true.
    const past = await call(app, 'POST', '/api/v1/blocks', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        startDate: dayOffset(-10),
        endDate: dayOffset(-8),
        kind: 'other',
        reason: 'Past block',
      },
    });
    expect(past.statusCode).toBe(201);
    const visibleDefault = json(await call(app, 'GET', '/api/v1/blocks', { as: gm })).data;
    expect(visibleDefault.some((b: any) => b.id === json(past).data.id)).toBe(false);
    const visibleAll = json(await call(app, 'GET', '/api/v1/blocks?includePast=true', { as: gm })).data;
    expect(visibleAll.some((b: any) => b.id === json(past).data.id)).toBe(true);
  });

  it('rejects over-allocation blocks, validates unit-level blocks and per-unit availability', async () => {
    await resetTestDatabase({ units: 2, unitsType2: 0 });
    const gm = await loginAs(app, 'gm');

    const units = json(await call(app, 'GET', `/api/v1/units?unitTypeId=${TYPE1}`, { as: gm })).data;
    expect(units.length).toBe(2);
    const [unitA, unitB] = units;

    // Unit-level block reduces availability by one unit.
    const blockUnit = await call(app, 'POST', '/api/v1/blocks', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        unitId: unitA.id,
        startDate: dayOffset(5),
        endDate: dayOffset(7),
        kind: 'maintenance',
        reason: 'Repair',
      },
    });
    expect(blockUnit.statusCode).toBe(201);
    expect(json(blockUnit).data.unitId).toBe(unitA.id);
    expect(json(blockUnit).data.unitCode).toBe(unitA.code);

    const avail = json(
      await call(app, 'GET', `/api/v1/availability?unitTypeId=${TYPE1}&from=${dayOffset(5)}&to=${dayOffset(7)}`, { as: gm }),
    ).data[0];
    expect(avail.minAvailable).toBe(1);
    expect(avail.nights[0]).toMatchObject({ sellable: 1, blocked: 1, available: 1 });

    // Units list exposes upcomingBlock for unitA.
    const unitList = json(await call(app, 'GET', `/api/v1/units?unitTypeId=${TYPE1}`, { as: gm })).data;
    const rowA = unitList.find((u: any) => u.id === unitA.id);
    expect(rowA.upcomingBlock).toMatchObject({ kind: 'maintenance', reason: 'Repair', startDate: dayOffset(5) });

    // Unit type mismatch is rejected.
    const mismatch = await call(app, 'POST', '/api/v1/blocks', {
      as: gm,
      body: {
        unitTypeId: TYPE2,
        unitId: unitA.id,
        startDate: dayOffset(5),
        endDate: dayOffset(7),
        kind: 'other',
        reason: 'Mismatch',
      },
    });
    // TYPE2 has no units after reset (unitsType2: 0) but the type still exists; unit mismatch → 422.
    expect(mismatch.statusCode).toBe(422);

    // Fill remaining capacity with a reservation.
    const hold = json(
      await call(app, 'POST', '/api/v1/public/holds', {
        body: {
          unitTypeId: TYPE1,
          ratePlanId: FLEX,
          checkIn: dayOffset(5),
          checkOut: dayOffset(7),
          adults: 2,
          guest: { firstName: 'Full', lastName: 'House', email: 'full@example.com', preferredLanguage: 'en' },
        },
      }),
    ).data;
    const booked = await call(app, 'POST', '/api/v1/public/bookings', {
      body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true },
    });
    expect(booked.statusCode).toBe(201);

    // Adding another pool-level block now would over-allocate.
    const over = await call(app, 'POST', '/api/v1/blocks', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        startDate: dayOffset(5),
        endDate: dayOffset(7),
        kind: 'out_of_order',
        reason: 'Should fail',
      },
    });
    expect(over.statusCode).toBe(409);
    expect(json(over).error.code).toBe('OVER_ALLOCATION');
    expect(json(over).error.details.date).toBe(dayOffset(5));

    // The units list now shows currentStay for the booked unit? It is unassigned (pooled), so still null.
    const unitsAfter = json(await call(app, 'GET', `/api/v1/units?unitTypeId=${TYPE1}`, { as: gm })).data;
    expect(unitsAfter.every((u: any) => u.currentStay === null)).toBe(true);
    expect(unitB.code).toMatch(/^B-G-/);
    expect(await countRows('availability_blocks')).toBe(1);
  });
});

describe('guests module', () => {
  it('lists guests with stay aggregates and masked/raw contact per permission', async () => {
    // Create a guest via a public booking.
    const hold = json(
      await call(app, 'POST', '/api/v1/public/holds', {
        body: {
          unitTypeId: TYPE1,
          ratePlanId: FLEX,
          checkIn: dayOffset(5),
          checkOut: dayOffset(7),
          adults: 2,
          guest: {
            firstName: 'Jane',
            lastName: 'Doe',
            email: 'jane.doe@example.com',
            phone: '+212600000000',
            country: 'MA',
            preferredLanguage: 'en',
          },
        },
      }),
    ).data;
    await call(app, 'POST', '/api/v1/public/bookings', {
      body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true },
    });

    const gm = await loginAs(app, 'gm');
    const listRes = await call(app, 'GET', '/api/v1/guests', { as: gm });
    expect(listRes.statusCode).toBe(200);
    const listJson = json(listRes);
    expect(listJson.meta).toMatchObject({ total: 1, page: 1, pageSize: 50 });
    const guest = listJson.data[0];
    expect(guest.email).toBe('jane.doe@example.com');
    expect(guest.emailMasked).toContain('@example.com');
    expect(guest.phone).toBe('+212600000000');
    expect(guest.phoneMasked).toContain('0000');
    expect(guest.stays).toBe(1);
    expect(guest.totalSpentMinor).toBe(0);
    expect(guest.lastStayCheckIn).toBe(dayOffset(5));

    const detailRes = await call(app, 'GET', `/api/v1/guests/${guest.id}`, { as: gm });
    expect(detailRes.statusCode).toBe(200);
    const detail = json(detailRes).data;
    expect(detail.reservations.length).toBe(1);
    expect(detail.reservations[0].unitTypeName.en).toBe('Garden bungalow');
    expect(detail.reservations[0].channelCode).toBe('website');
    expect(detail.addressLine).toBeNull();

    const missing = await call(app, 'GET', `/api/v1/guests/${FIXTURE.gmId}`, { as: gm });
    expect(missing.statusCode).toBe(404);
  });

  it('updates guests, masks document numbers, prevents duplicate emails and filters correctly', async () => {
    const gm = await loginAs(app, 'gm');
    // Two guests via manual reservations.
    const res1 = await call(app, 'POST', '/api/v1/reservations', {
      as: gm,
      body: {
        guest: { firstName: 'Alice', lastName: 'Martin', email: 'alice@example.com', phone: '+212600000001', preferredLanguage: 'fr', marketingConsent: false },
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        checkIn: dayOffset(0),
        checkOut: dayOffset(1),
        adults: 2,
      },
    });
    expect(res1.statusCode).toBe(201);
    const res2 = await call(app, 'POST', '/api/v1/reservations', {
      as: gm,
      body: {
        guest: { firstName: 'Bob', lastName: 'Bernard', email: 'bob@example.com', phone: '+212600000002', preferredLanguage: 'en', marketingConsent: false },
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        checkIn: dayOffset(3),
        checkOut: dayOffset(4),
        adults: 2,
      },
    });
    expect(res2.statusCode).toBe(201);

    const guests = json(await call(app, 'GET', '/api/v1/guests', { as: gm })).data;
    expect(guests.length).toBe(2);
    const alice = guests.find((g: any) => g.email === 'alice@example.com');
    const bob = guests.find((g: any) => g.email === 'bob@example.com');

    const patchRes = await call(app, 'PATCH', `/api/v1/guests/${alice.id}`, {
      as: gm,
      body: {
        firstName: 'Alicia',
        country: 'fr',
        city: 'Casablanca',
        addressLine: '12 Rue des Jardins',
        postalCode: '20000',
        preferredLanguage: 'en',
        marketingConsent: true,
        vip: true,
        notes: 'Prefers sea view',
        documentType: 'passport',
        documentNumber: 'P-PORT-987654',
        documentNationality: 'fr',
        documentExpiresOn: '2032-06-30',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = json(patchRes).data;
    expect(updated.firstName).toBe('Alicia');
    expect(updated.country).toBe('FR');
    expect(updated.city).toBe('Casablanca');
    expect(updated.marketingConsent).toBe(true);
    expect(updated.vip).toBe(true);
    expect(updated.documentType).toBe('passport');
    expect(updated.documentNumberMasked).toBe('••••7654');
    expect(updated.documentNationality).toBe('FR');
    expect(updated.documentExpiresOn).toBeUndefined(); // not part of GuestDetail DTO
    expect(JSON.stringify(updated)).not.toContain('987654');
    // Raw document number never stored.
    const dbRow = await query(`SELECT document_number_masked FROM guests WHERE id = $1`, [alice.id]);
    expect(dbRow.rows[0].document_number_masked).toBe('••••7654');
    const allGuests = await query(`SELECT * FROM guests`);
    expect(JSON.stringify(allGuests.rows)).not.toContain('987654');

    const auditRes = await query(`SELECT diff FROM audit_events WHERE action = 'guest.update' AND entity_id = $1`, [alice.id]);
    expect(auditRes.rows.length).toBe(1);
    expect(JSON.stringify(auditRes.rows[0].diff)).not.toContain('987654');
    expect(JSON.stringify(auditRes.rows[0].diff)).toContain('7654');

    // Duplicate email conflict.
    const dupPatch = await call(app, 'PATCH', `/api/v1/guests/${alice.id}`, {
      as: gm,
      body: { email: 'bob@example.com' },
    });
    expect(dupPatch.statusCode).toBe(409);
    expect(json(dupPatch).error.code).toBe('DUPLICATE');

    // Filters.
    const vipList = json(await call(app, 'GET', '/api/v1/guests?vip=true', { as: gm })).data;
    expect(vipList.length).toBe(1);
    expect(vipList[0].id).toBe(alice.id);
    const consentList = json(await call(app, 'GET', '/api/v1/guests?marketingConsent=true', { as: gm })).data;
    expect(consentList.length).toBe(1);
    const searchList = json(await call(app, 'GET', '/api/v1/guests?search=Bernard', { as: gm })).data;
    expect(searchList.length).toBe(1);
    expect(searchList[0].id).toBe(bob.id);

    // Housekeeper detail is masked.
    const housekeeper = await loginAs(app, 'housekeeper');
    const hkDetail = await call(app, 'GET', `/api/v1/guests/${alice.id}`, { as: housekeeper });
    expect(hkDetail.statusCode).toBe(200);
    expect(json(hkDetail).data.email).toBeNull();
    expect(json(hkDetail).data.emailMasked).toBeTruthy();
    expect(json(hkDetail).data.phone).toBeNull();
    const hkPatch = await call(app, 'PATCH', `/api/v1/guests/${alice.id}`, { as: housekeeper, body: { vip: false } });
    expect(hkPatch.statusCode).toBe(403);

    // Complete a stay to verify totalSpentMinor updates.
    const resId = json(res1).data.id;
    const checkIn = await call(app, 'POST', `/api/v1/reservations/${resId}/check-in`, {
      as: gm,
      body: { idVerified: true },
    });
    expect(checkIn.statusCode).toBe(200);
    const checkOut = await call(app, 'POST', `/api/v1/reservations/${resId}/check-out`, { as: gm, body: {} });
    expect(checkOut.statusCode).toBe(200);
    const total = json(checkOut).data.totalMinor;
    const afterStay = json(await call(app, 'GET', `/api/v1/guests?search=Alicia`, { as: gm })).data[0];
    expect(afterStay.stays).toBe(1);
    expect(afterStay.totalSpentMinor).toBe(total);
    expect(afterStay.lastStayCheckIn).toBe(dayOffset(0));
  });
});
