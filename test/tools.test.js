import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMedicine, createToolRunner, NEAR_KM, spokenDistance } from '../src/tools.js';

// Fixed times in Lagos (UTC+1), so "open now" doesn't depend on when the tests run.
const NOON = new Date('2026-12-14T11:00:00Z');
const LATE_NIGHT = new Date('2026-12-14T22:30:00Z');
const sortedByPrice = (opts) => opts.map((o) => o.priceNaira).every((p, i, a) => i === 0 || a[i - 1] <= p);

test('finds the cheapest pharmacies for a brand name, cheapest first', () => {
  const r = findMedicine({ medicine: 'Augmentin' }, NOON);
  assert.equal(r.found, true);
  assert.ok(sortedByPrice(r.results[0].options));
  assert.equal(r.results[0].options[0].pharmacy, 'Allen Discount Chemist');
});

test('late at night, pharmacies that are open come first', () => {
  const opts = findMedicine({ medicine: 'Augmentin', area: 'Ogba' }, LATE_NIGHT).results[0].options;
  assert.equal(opts[0].pharmacy, 'Ogba Night Pharmacy');
  assert.equal(opts[0].openNow, true);
  assert.equal(opts.find((o) => o.pharmacy === 'Ogba Family Pharmacy').openNow, false);
});

test('matches generic names; near the caller, cheapest first, with distances', () => {
  const r = findMedicine({ medicine: 'paracetamol', area: 'Opebi' }, NOON);
  assert.equal(r.callerArea, 'Opebi');
  assert.equal(r.results[0].medicine, 'Panadol Extra');
  const opts = r.results[0].options;
  assert.ok(opts.every((o) => o.distanceKm <= NEAR_KM));
  assert.ok(sortedByPrice(opts));
});

test('understands landmarks like "Ogba market"', () => {
  const r = findMedicine({ medicine: 'Augmentin', area: 'near Ogba market' }, NOON);
  assert.equal(r.callerArea, 'Ogba');
  assert.equal(r.results[0].options[0].pharmacy, 'Ogba Family Pharmacy');
});

test('the nearest pharmacy is always included and marked', () => {
  const opts = findMedicine({ medicine: 'amoxil', area: 'Allen Avenue' }, NOON).results[0].options;
  const closest = opts.filter((o) => o.closest);
  assert.equal(closest.length, 1);
  assert.equal(closest[0].distanceKm, Math.min(...opts.map((o) => o.distanceKm)));
});

test('when nothing is near, returns the nearest ones by distance', () => {
  const r = findMedicine({ medicine: 'insulin', area: 'Oregun' }, NOON);
  assert.match(r.note, /Nothing within/);
  const d = r.results[0].options.map((o) => o.distanceKm);
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
});

test('unknown area gives no distances and asks for a better area', () => {
  const r = findMedicine({ medicine: 'panadol', area: 'Lekki' });
  assert.match(r.note, /not an area we know/);
  assert.ok(r.results[0].options.every((o) => o.distanceKm === undefined));
});

test('reports unknown medicines', () => {
  const r = findMedicine({ medicine: 'unobtainium' });
  assert.equal(r.found, false);
  assert.ok(r.medicinesWeCover.length > 0);
});

test('SMS is simulated in text mode and rejects unknown pharmacies', async () => {
  const ctx = { callerNumber: null, smsSent: 0, endRequested: false, simulateSms: true };
  const run = createToolRunner(ctx);
  const res = await run('text_pharmacy_details', { pharmacy_id: 'allen-care', medicine: 'Augmentin' });
  assert.equal(res.simulated, true);
  const bad = await run('text_pharmacy_details', { pharmacy_id: 'nope', medicine: 'Augmentin' });
  assert.equal(bad.sent, false);
});

test('browser callers (no phone number) are told the text cannot be sent', async () => {
  const ctx = { callerNumber: null, smsSent: 0, endRequested: false };
  const res = await createToolRunner(ctx)('text_pharmacy_details', { pharmacy_id: 'allen-care', medicine: 'Augmentin' });
  assert.equal(res.sent, false);
  assert.match(res.reason, /browser/);
});

test('end_call flags the call for hang-up', async () => {
  const ctx = { callerNumber: null, smsSent: 0, endRequested: false };
  await createToolRunner(ctx)('end_call', {});
  assert.equal(ctx.endRequested, true);
});

test('end_call is refused unless the caller sounded done', async () => {
  const ctx = { callerNumber: null, smsSent: 0, endRequested: false, lastCallerText: 'My head dey pain me, wetin I go take care' };
  const run = createToolRunner(ctx);
  assert.equal((await run('end_call', {})).ok, false);
  assert.equal(ctx.endRequested, false);
  for (const bye of ['Thank you, that\'s all', 'okay bye', 'No, I\'m fine', 'e don do, thank you']) {
    ctx.lastCallerText = bye;
    assert.equal((await run('end_call', {})).ok, true, bye);
  }
});

test('distances are given in words the voice can say', () => {
  assert.equal(spokenDistance(0.2), "just a few minutes' walk");
  assert.equal(spokenDistance(1.1), 'about one kilometre');
  assert.equal(spokenDistance(1.4), 'about one and a half kilometres');
});
