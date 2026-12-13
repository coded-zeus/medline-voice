import { readFileSync } from 'node:fs';
import { config } from './config.js';
import { jsonStore } from './store.js';

const readJson = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    if (fallback !== undefined && err.code === 'ENOENT') return fallback;
    throw err;
  }
};

export const { medicines } = readJson(new URL('../data/medicines.json', import.meta.url));
const db = readJson(config.dataFile);
export const { areas, pharmacies } = db;
export const coverage = db.coverage ?? 'Ikeja, Lagos';
const phones = readJson(config.phonesFile, {});

// Price and stock changes pharmacies send by text: { [pharmacyId]: { [medicineId]: { price, at } } }.
// price null means out of stock.
const updates = jsonStore(config.updatesFile, {});

export const normalize = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Nigerian numbers in any common form ("0803 123 4567", "2348031234567") to +234...
export function toE164(phone) {
  const raw = String(phone ?? '').replace(/^whatsapp:/, '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (raw.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('234')) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+234${digits.slice(1)}`;
  return `+${digits}`;
}

// Every medicine whose name, generic name or alias overlaps the query.
export function matchMedicines(query) {
  const q = normalize(query);
  if (!q) return [];
  return medicines.filter((m) =>
    [m.name, m.generic, ...m.aliases].some((n) => {
      const x = normalize(n);
      return x.includes(q) || q.includes(x);
    }),
  );
}

// One medicine for a pharmacy's text, like "augmentin" or "AUGMENTIN 625". Prefers an exact name.
export function bestMedicine(query) {
  const q = normalize(query);
  const exact = medicines.filter((m) => [m.id, m.name, ...m.aliases].some((n) => normalize(n) === q));
  if (exact.length === 1) return { medicine: exact[0] };
  const all = matchMedicines(query);
  if (all.length === 1) return { medicine: all[0] };
  return { candidates: all };
}

export const medicineById = (id) => medicines.find((m) => m.id === id);
export const pharmacyById = (id) => pharmacies.find((p) => p.id === id);
export const phoneOf = (pharmacy) => toE164(phones[pharmacy.id] ?? pharmacy.phone);

export function pharmacyByPhone(phone) {
  const n = toE164(phone);
  if (!n) return null;
  if (n === toE164(config.demoPharmacyPhone)) return pharmacyById(config.demoPharmacyId) ?? pharmacies[0];
  return pharmacies.find((p) => phoneOf(p) === n) ?? null;
}

// What the pharmacy has now: survey prices with any texted updates on top.
// { [medicineId]: { price, checkedAt } }
export function stockOf(pharmacy) {
  const stock = {};
  for (const [id, price] of Object.entries(pharmacy.stock)) stock[id] = { price, checkedAt: pharmacy.checkedOn };
  for (const [id, u] of Object.entries(updates.get()[pharmacy.id] ?? {})) {
    if (u.price == null) delete stock[id];
    else stock[id] = { price: u.price, checkedAt: u.at };
  }
  return stock;
}

export function setStock(pharmacyId, medicineId, price) {
  const all = updates.get();
  all[pharmacyId] ??= {};
  all[pharmacyId][medicineId] = { price, at: new Date().toISOString() };
  updates.save();
}

// "today", "3 days ago": easy for the voice to say, no date maths for the model.
export function ageInWords(iso, now = Date.now()) {
  if (!iso) return undefined;
  const days = Math.floor((now - new Date(iso)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return 'over two months ago';
}

export const naira = (n) => `N${Number(n).toLocaleString('en-NG')}`;

export const lagosTime = (date) =>
  new Date(date).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }).replace(/\s/g, '').toLowerCase();
