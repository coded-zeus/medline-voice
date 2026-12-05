import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';

// Remembers returning callers: their area and last few searches. Callers are stored
// under a hash of their number, so the file never holds phone numbers.

const MAX_SEARCHES = 3;
let store = null;

const keyFor = (callerId) => createHash('sha256').update(String(callerId)).digest('hex').slice(0, 32);

function load() {
  if (store) return store;
  try {
    store = JSON.parse(readFileSync(config.memoryFile, 'utf8'));
  } catch {
    store = {};
  }
  return store;
}

function save() {
  mkdirSync(dirname(config.memoryFile), { recursive: true });
  const tmp = `${config.memoryFile}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2));
  renameSync(tmp, config.memoryFile);
}

export function recall(callerId) {
  if (!callerId) return null;
  return load()[keyFor(callerId)] ?? null;
}

export function remember(callerId, { area, searches = [], pidgin = false }) {
  if (!callerId || (!area && searches.length === 0)) return;
  const all = load();
  const key = keyFor(callerId);
  const prev = all[key] ?? { calls: 0, searches: [] };
  all[key] = {
    calls: prev.calls + 1,
    lastCallAt: new Date().toISOString(),
    area: area ?? prev.area,
    pidgin: pidgin || prev.pidgin || false,
    searches: [...searches, ...prev.searches].slice(0, MAX_SEARCHES),
  };
  save();
}

function timeAgo(iso) {
  const days = Math.floor((Date.now() - new Date(iso)) / 86_400_000);
  if (days <= 0) return 'earlier today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  return 'a while ago';
}

// Greeting for the start of the call.
export function greetingFor(memory, fallback) {
  const last = memory?.searches?.[0];
  if (!last) return fallback;
  if (memory.pidgin) return `Welcome back to MedLine! Last time you find ${last.medicine}. Wetin you need today?`;
  return `Welcome back to MedLine! Last time you asked about ${last.medicine}. What can I find for you today?`;
}

// Context for the model, so it can use what it knows without reciting it.
export function memoryNote(memory) {
  if (!memory) return '';
  const lines = memory.searches.map((s) =>
    `- ${timeAgo(s.at)}: ${s.medicine}${s.pharmacy ? `, cheapest near them was ${s.pharmacy} at ${s.priceNaira} naira` : ''}`);
  return `

Returning caller (call number ${memory.calls + 1}):
${memory.area ? `- Their usual area: ${memory.area}. Assume it unless they say otherwise, but confirm it briefly the first time you search.\n` : ''}${lines.join('\n')}
Use this naturally only when it helps, for example "Same area as last time?". Do not read their history back to them. Prices may have changed, so always search again.`;
}
