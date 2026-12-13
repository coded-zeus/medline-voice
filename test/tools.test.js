import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMedicine, createToolRunner, NEAR_KM } from '../src/tools.js';

test('finds the cheapest pharmacies for a brand name, cheapest first', () => {
  const r = findMedicine({ medicine: 'Augmentin' });
  assert.equal(r.found, true);
  const prices = r.results[0].options.map((o) => o.priceNaira);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal(r.results[0].options[0].pharmacy, 'Ogba Family Pharmacy');
});

test('matches generic names; near the caller, cheapest first, with distances', () => {
  const r = findMedicine({ medicine: 'paracetamol', area: 'Opebi' });
  assert.equal(r.callerArea, 'Opebi');
  assert.equal(r.results[0].medicine, 'Panadol 500mg');
  const opts = r.results[0].options;
  assert.ok(opts.every((o) => o.distanceKm <= NEAR_KM));
  assert.deepEqual(opts.map((o) => o.priceNaira), [...opts.map((o) => o.priceNaira)].sort((a, b) => a - b));
});

test('understands landmarks like "Ogba market"', () => {
  const r = findMedicine({ medicine: 'Augmentin', area: 'near Ogba market' });
  assert.equal(r.callerArea, 'Ogba');
  assert.equal(r.results[0].options[0].pharmacy, 'Ogba Family Pharmacy');
});

test('when nothing is near, returns the nearest ones by distance', () => {
  const r = findMedicine({ medicine: 'ciprotab', area: 'Maryland' });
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
