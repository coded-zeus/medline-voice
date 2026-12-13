import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Own folder for price updates and reservations, so other test files never see these changes.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'medline-res-'));
const { setTransport } = await import('../src/messaging.js');
const { createReservation } = await import('../src/reservations.js');
const { handleInboundText } = await import('../src/inbound.js');
const { findMedicine, createToolRunner } = await import('../src/tools.js');

// test/pharmacy-phones.json gives Allen Care Pharmacy the number 0803 000 0001.
const PHARMACY = '+2348030000001';
const CALLER = '+2348099999999';
const sent = [];
setTransport(async (msg) => sent.push(msg));
const lastTo = (to) => sent.filter((m) => m.to === to).at(-1)?.body;

test('a caller reserves, the pharmacy says YES, and the caller is told by text and on the call', async () => {
  const heard = [];
  const r = await createReservation({ pharmacyId: 'allen-care', medicine: 'augmentin', callerNumber: CALLER, onUpdate: (x) => heard.push(x.status) });
  assert.equal(r.ok, true);
  const ask = lastTo(PHARMACY);
  assert.match(ask, /Augmentin 625mg .* N14,150/);
  const code = ask.match(/YES (\d{4})/)[1];

  const reply = await handleInboundText(PHARMACY, `yes ${code}`);
  assert.match(reply, /thank you/i);
  assert.match(lastTo(CALLER), /holding 1 x Augmentin 625mg/);
  assert.deepEqual(heard, ['confirmed']);

  assert.match(await handleInboundText(PHARMACY, `YES ${code}`), /no open request/);
});

test('with two open requests the pharmacy must give the code, and NO tells the caller', async () => {
  await createReservation({ pharmacyId: 'allen-care', medicine: 'panadol', callerNumber: CALLER });
  await createReservation({ pharmacyId: 'allen-care', medicine: 'flagyl', callerNumber: CALLER });
  assert.match(await handleInboundText(PHARMACY, 'Yes'), /2 open requests/);
  const code = lastTo(PHARMACY).match(/NO (\d{4})/)[1];
  await handleInboundText(PHARMACY, `No ${code}`);
  assert.match(lastTo(CALLER), /can't hold Flagyl/);
});

test('limits: per caller per day, browser callers, and pharmacies without a phone', async () => {
  assert.match((await createReservation({ pharmacyId: 'allen-care', medicine: 'coartem', callerNumber: CALLER })).reason, /limit/);
  assert.match((await createReservation({ pharmacyId: 'allen-care', medicine: 'coartem' })).reason, /browser call/);
  assert.match((await createReservation({ pharmacyId: 'ogba-family', medicine: 'coartem', callerNumber: '+2348011111111' })).reason, /does not take reservations/);
  assert.match((await createReservation({ pharmacyId: 'allen-care', medicine: 'insulin', callerNumber: '+2348011111111' })).reason, /does not list/);
});

test('only one reservation per call through the voice tool', async () => {
  const ctx = { callerNumber: '+2348022222222', smsSent: 0 };
  const run = createToolRunner(ctx);
  assert.equal((await run('reserve_medicine', { pharmacy_id: 'allen-care', medicine: 'amoxil' })).ok, true);
  assert.match((await run('reserve_medicine', { pharmacy_id: 'allen-care', medicine: 'panadol' })).reason, /one reservation per call/);
});

test('pharmacies update prices and stock by text, and searches see it', async () => {
  assert.match(await handleInboundText(PHARMACY, 'PRICE AUGMENTIN 6,100'), /now N6,100/);
  const aug = findMedicine({ medicine: 'augmentin', area: 'Allen Avenue' }).results[0].options.find((o) => o.pharmacyId === 'allen-care');
  assert.equal(aug.priceNaira, 6100);
  assert.equal(aug.priceChecked, 'today');

  assert.match(await handleInboundText(PHARMACY, 'out of stock flagyl'), /out of stock/);
  const flagyl = findMedicine({ medicine: 'flagyl' }).results[0].options;
  assert.ok(flagyl.every((o) => o.pharmacyId !== 'allen-care'));

  assert.match(await handleInboundText(PHARMACY, 'price insulin 9500'), /Mixtard 30 insulin .* N9,500/);
  assert.match(await handleInboundText(PHARMACY, 'price augmentin 5'), /doesn't look like a price/);
  assert.match(await handleInboundText(PHARMACY, 'price unobtainium 500'), /don't list/);
  assert.match(await handleInboundText(PHARMACY, 'hello'), /PRICE AUGMENTIN 6500/);
});

test('browser callers play the pharmacy on screen; nothing is texted', async () => {
  const before = sent.length;
  const ctx = { callerNumber: null, webId: 'abcdefgh12', smsSent: 0 };
  const res = await createToolRunner(ctx)('reserve_medicine', { pharmacy_id: 'ogba-family', medicine: 'coartem' });
  assert.equal(res.ok, true);
  assert.equal(sent.length, before);
  assert.equal(await handleInboundText('web:zzzzzzzz99', 'YES'), null);
  assert.match(await handleInboundText('web:abcdefgh12', 'YES'), /thank you/i);
});

test('texts from unknown numbers get no reply', async () => {
  assert.equal(await handleInboundText('+2348077777777', 'PRICE AUGMENTIN 100'), null);
  assert.equal(await handleInboundText('+2348077777777', 'yes'), null);
});
