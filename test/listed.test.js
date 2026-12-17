import { test } from 'node:test';
import assert from 'node:assert/strict';

// The real Lagos pharmacies and their listed prices. Each test file runs in its own process,
// so this one can point at the listed data before anything loads it.
process.env.DATA_FILE = new URL('../data/listed-pharmacies.json', import.meta.url).pathname;
const { findMedicine, openNow } = await import('../src/tools.js');
const { pharmacies, medicines, phoneOf } = await import('../src/data.js');
const { createReservation } = await import('../src/reservations.js');

// Lagos is UTC+1. 14 December 2026 is a Monday, 20 December a Sunday.
const MONDAY_NOON = new Date('2026-12-14T11:00:00Z');
const MONDAY_3AM = new Date('2026-12-14T02:00:00Z');
const SUNDAY_9AM = new Date('2026-12-20T08:00:00Z');
const SUNDAY_NOON = new Date('2026-12-20T11:00:00Z');
const SATURDAY_7_45PM = new Date('2026-12-19T18:45:00Z');
const byId = (id) => pharmacies.find((p) => p.id === id);

test('every listed pharmacy has a place on the map, hours and prices for known medicines', () => {
  assert.ok(pharmacies.length >= 20);
  const ids = new Set(medicines.map((m) => m.id));
  for (const p of pharmacies) {
    assert.equal(p.listed, true);
    assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lng), p.id);
    assert.equal(typeof openNow(p, MONDAY_NOON), p.opens ? 'boolean' : 'object', p.id); // null when hours are not published
    assert.ok(Object.keys(p.stock).length > 10, p.id);
    for (const [id, price] of Object.entries(p.stock)) assert.ok(ids.has(id) && price > 0, `${p.id} ${id}`);
  }
});

test('no real pharmacy has a phone number on file, so none can be texted by mistake', () => {
  assert.ok(pharmacies.every((p) => !phoneOf(p)));
});

test('hours follow the day of the week', () => {
  assert.equal(openNow(byId('healthplus-allen'), MONDAY_3AM), true); // 24 hours
  assert.equal(openNow(byId('healthplus-surulere'), MONDAY_3AM), false);
  assert.equal(openNow(byId('healthplus-surulere'), SUNDAY_9AM), false); // opens 10am on Sunday
  assert.equal(openNow(byId('healthplus-palms'), SUNDAY_9AM), true); // opens 9am on Sunday
  assert.equal(openNow(byId('healthplus-marina'), SUNDAY_NOON), false); // closed on Sunday
  assert.equal(openNow(byId('asset-allen'), SATURDAY_7_45PM), true); // Saturday closes at 8pm
  assert.equal(openNow(byId('asset-allen'), SUNDAY_NOON), false);
});

test('areas across Lagos resolve to the right place', () => {
  const area = (a) => findMedicine({ medicine: 'coartem', area: a }, MONDAY_NOON).callerArea;
  assert.equal(area('Surulere'), 'Surulere');
  assert.equal(area('I dey Lekki Phase 1'), 'Lekki Phase 1');
  assert.equal(area('lekki'), 'Lekki Phase 1');
  assert.equal(area('Ikota, Lekki'), 'Ikota');
  assert.equal(area('VI'), 'Victoria Island');
  assert.equal(area('computer village'), 'Computer Village');
  assert.equal(area('Ikeja'), 'Ikeja');
  assert.equal(area('Ikeja GRA'), 'Ikeja GRA');
  assert.ok(!area('Abuja'));
  assert.equal(findMedicine({ medicine: 'flagyl 400mg' }, MONDAY_NOON).found, false); // nobody lists the tablets
  const flagyl = findMedicine({ medicine: 'flagyl' }, MONDAY_NOON).results.map((r) => r.medicine);
  assert.ok(flagyl.includes('Flagyl Suspension 100ml'));
  assert.ok(flagyl.every((name) => /flagyl/i.test(name)));
});

test('a caller gets the nearest branch, with the listed price marked', () => {
  const r = findMedicine({ medicine: 'coartem', area: 'Yaba' }, MONDAY_NOON);
  const first = r.results[0].options[0];
  assert.equal(first.pharmacy, 'HealthPlus Tejuosho');
  assert.equal(first.listedPrice, true);
  assert.ok(first.priceNaira > 1000);
});

test('around Allen, the three price lists are compared', () => {
  const opts = findMedicine({ medicine: 'lonart', area: 'Allen Avenue' }, MONDAY_NOON).results[0].options;
  const names = opts.map((o) => o.pharmacy);
  assert.ok(names.includes('Asset Pharmacy') && names.includes('HealthPlus Allen'));
  assert.equal(findMedicine({ medicine: 'lonart', area: 'Ketu' }, MONDAY_NOON).results[0].options[0].pharmacy, 'HubPharm');
});

test('a hold for a real pharmacy on a phone call is refused when there is no test phone', async () => {
  const r = await createReservation({ pharmacyId: 'healthplus-surulere', medicine: 'coartem', callerNumber: '+2348030000001' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /does not take reservations by text yet/);
});

test('a broad name gives a few medicines and says there are more', () => {
  const r = findMedicine({ medicine: 'benylin', area: 'Ikeja' }, MONDAY_NOON);
  assert.equal(r.results.length, 6);
  assert.ok(r.results.every((x) => x.medicine.startsWith('Benylin')));
  assert.match(r.moreMatches, /more medicines match/);
  assert.equal(findMedicine({ medicine: 'augmentin', area: 'Ikeja' }, MONDAY_NOON).moreMatches, undefined);
  assert.ok(findMedicine({ medicine: 'zzzz' }, MONDAY_NOON).medicinesWeCover.length <= 40);
});
