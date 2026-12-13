// Turns survey files from public/survey.html into MedLine's pharmacy data.
//   npm run import-survey -- ~/Downloads/medline-survey-2026-12-14.json [more files...]
// Writes data/pharmacies.json (safe to commit) and data/pharmacy-phones.json (never committed).
// Add --coverage "Yaba, Lagos" if you surveyed somewhere other than Ikeja.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const args = process.argv.slice(2);
const coverageAt = args.indexOf('--coverage');
const coverage = coverageAt >= 0 ? args.splice(coverageAt, 2)[1] : 'Ikeja, Lagos';
const files = args;
if (!files.length) {
  console.error('Usage: npm run import-survey -- <survey file.json> [more files...] [--coverage "Ikeja, Lagos"]');
  process.exit(1);
}

const { medicines } = JSON.parse(readFileSync(here('../data/medicines.json'), 'utf8'));
const { areas: knownAreas } = JSON.parse(readFileSync(here('../data/sample-pharmacies.json'), 'utf8'));
const normalize = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (s) => normalize(s).replace(/ /g, '-');

// "6.6018, 3.3515" or a Google Maps link with the coordinates in it.
function parseLocation(text) {
  const s = decodeURIComponent(String(text ?? ''));
  const m = s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ?? s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/)
    ?? s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ?? s.match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
  if (!m) return null;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

// Short links (maps.app.goo.gl) only show coordinates after following the redirect.
async function resolveLocation(text) {
  const direct = parseLocation(text);
  if (direct || !/^https?:\/\//.test(String(text).trim())) return direct;
  try {
    const res = await fetch(String(text).trim(), { redirect: 'follow', signal: AbortSignal.timeout(10000) });
    return parseLocation(res.url) ?? parseLocation(await res.text());
  } catch {
    return null;
  }
}

const toE164 = (phone) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('234')) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+234${digits.slice(1)}`;
  return String(phone).trim().startsWith('+') ? `+${digits}` : null;
};

// Same pharmacy saved twice (or in two files): keep the latest.
const byId = new Map();
for (const file of files) {
  for (const e of JSON.parse(readFileSync(file, 'utf8')).entries ?? []) {
    const prev = byId.get(e.id);
    if (!prev || e.checkedOn >= prev.checkedOn) byId.set(e.id, e);
  }
}

const problems = [];
const pharmacies = [];
const phones = {};
const areas = structuredClone(knownAreas);
const findArea = (name) => areas.find((a) => [a.name, ...a.aliases].some((n) => normalize(n) === normalize(name)));
const ids = new Set();

for (const e of byId.values()) {
  if (!e.permission) { problems.push(`${e.name}: skipped, no permission to list.`); continue; }

  let place = await resolveLocation(e.location);
  const area = findArea(e.area);
  if (!place && area) {
    problems.push(`${e.name}: no location, using the middle of ${area.name}. Distances will be rough.`);
    place = { lat: area.lat, lng: area.lng };
  }
  if (!place) { problems.push(`${e.name}: skipped, no location and "${e.area}" is not a known area. Add a Google Maps link.`); continue; }
  if (!area) {
    areas.push({ name: e.area.trim(), aliases: [], lat: place.lat, lng: place.lng });
    problems.push(`${e.name}: added "${e.area}" as a new area.`);
  }

  const stock = {};
  for (const [id, price] of Object.entries(e.prices ?? {})) {
    if (!medicines.some((m) => m.id === id)) continue;
    if (!(price >= 50 && price <= 2_000_000)) { problems.push(`${e.name}: ignored odd price ${price} for ${id}.`); continue; }
    stock[id] = price;
  }
  if (!Object.keys(stock).length) problems.push(`${e.name}: no prices.`);

  let id = slug(e.name);
  if (ids.has(id)) id = `${id}-${slug(e.area)}`;
  ids.add(id);

  const phone = toE164(e.phone);
  if (e.phone && !phone) problems.push(`${e.name}: could not read phone number "${e.phone}".`);
  if (phone && e.reservations) phones[id] = phone;

  pharmacies.push({
    id,
    name: e.name.trim(),
    area: (findArea(e.area) ?? area)?.name ?? e.area.trim(),
    address: e.address?.trim() || e.area.trim(),
    landmark: e.landmark?.trim() || '',
    hours: e.hours?.trim() || 'hours not known',
    stock,
    checkedOn: e.checkedOn,
    lat: Math.round(place.lat * 1e5) / 1e5,
    lng: Math.round(place.lng * 1e5) / 1e5,
  });
}

if (!pharmacies.length) {
  console.error('No pharmacies to import.\n' + problems.join('\n'));
  process.exit(1);
}

writeFileSync(here('../data/pharmacies.json'), `${JSON.stringify({
  _note: 'Collected in person or by phone, with each pharmacy\'s permission to be listed. Prices can change; pharmacies can update them by text.',
  coverage,
  areas,
  pharmacies,
}, null, 2)}\n`);
writeFileSync(here('../data/pharmacy-phones.json'), `${JSON.stringify(phones, null, 2)}\n`);

console.log(`Imported ${pharmacies.length} pharmacies (${Object.keys(phones).length} take reservations by text).\n`);
console.log('Price spread across pharmacies (useful for the video):');
for (const m of medicines) {
  const prices = pharmacies.map((p) => p.stock[m.id]).filter(Boolean);
  if (prices.length < 2) continue;
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  console.log(`  ${m.name.padEnd(22)} N${lo.toLocaleString('en-NG')} to N${hi.toLocaleString('en-NG')} at ${prices.length} pharmacies${hi > lo ? ` (${Math.round((hi / lo - 1) * 100)}% gap)` : ''}`);
}
if (problems.length) console.log(`\nCheck these:\n  ${problems.join('\n  ')}`);
console.log('\nRestart MedLine to use the new data. On Render, also upload data/pharmacy-phones.json as a Secret File.');
