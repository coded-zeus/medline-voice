import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let memory;
let file;
before(async () => {
  file = join(mkdtempSync(join(tmpdir(), 'medline-')), 'callers.json');
  process.env.MEMORY_FILE = file;
  memory = await import('../src/memory.js');
});

test('new callers get the normal greeting and no note', () => {
  assert.equal(memory.recall('+2348000000001'), null);
  assert.equal(memory.greetingFor(null, 'Hello'), 'Hello');
  assert.equal(memory.memoryNote(null), '');
});

test('remembers area and searches, newest first, and greets them back', () => {
  const id = '+2348000000002';
  memory.remember(id, { area: 'Ogba', searches: [{ medicine: 'Coartem 20/120', pharmacy: 'Allen Care Pharmacy', priceNaira: 7200, at: new Date().toISOString() }] });
  memory.remember(id, { area: null, searches: [{ medicine: 'Panadol 500mg', at: new Date().toISOString() }], pidgin: true });

  const m = memory.recall(id);
  assert.equal(m.calls, 2);
  assert.equal(m.area, 'Ogba');
  assert.deepEqual(m.searches.map((s) => s.medicine), ['Panadol 500mg', 'Coartem 20/120']);
  assert.match(memory.greetingFor(m, 'Hello'), /Panadol/);
  assert.match(memory.memoryNote(m), /usual area: Ogba/);
});

test('does not store phone numbers in the file', () => {
  memory.remember('+2348000000003', { area: 'Opebi' });
  assert.ok(!readFileSync(file, 'utf8').includes('2348000000003'));
});

test('calls with nothing worth remembering are not saved', () => {
  memory.remember('+2348000000004', { area: null, searches: [] });
  assert.equal(memory.recall('+2348000000004'), null);
});
