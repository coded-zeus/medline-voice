import { readFileSync } from 'node:fs';
import twilio from 'twilio';
import { Type } from '@google/genai';
import { config } from './config.js';

const data = JSON.parse(readFileSync(new URL('../data/pharmacies.json', import.meta.url), 'utf8'));

const normalize = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Words to help speech recognition catch drug and place names.
export const medicineHints = [...new Map(
  data.medicines.flatMap((m) => [m.name.split(' ')[0], ...m.aliases])
    .concat(data.pharmacies.map((p) => p.area))
    .map((w) => [w.toLowerCase(), w]),
).values()];

function matchMedicines(query) {
  const q = normalize(query);
  if (!q) return [];
  return data.medicines.filter((m) =>
    [m.name, m.generic, ...m.aliases].some((n) => {
      const x = normalize(n);
      return x.includes(q) || q.includes(x);
    }),
  );
}

// Pharmacies this close to the caller count as "near"; the cheapest of those comes first.
export const NEAR_KM = 2.5;

function distanceKm(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Turn what the caller said ("near Ogba market", "Toyin") into a known place with coordinates.
function resolveArea(area) {
  const a = normalize(area);
  if (!a) return null;
  return data.areas.find((x) =>
    [x.name, ...x.aliases].some((n) => {
      const k = normalize(n);
      return a.includes(k) || k.includes(a);
    }),
  ) ?? null;
}

export function findMedicine({ medicine, area }) {
  const meds = matchMedicines(medicine);
  if (!meds.length) {
    return {
      found: false,
      message: `No medicine matching "${medicine}" in the database.`,
      medicinesWeCover: data.medicines.map((m) => m.name),
    };
  }

  const place = resolveArea(area);
  let note;
  if (area && !place) note = `"${area}" is not an area we know. Ask which part of Ikeja they are in. Distances are not available.`;
  if (!area) note = 'Caller area unknown, so these are the cheapest in Ikeja. Ask their area to find the nearest. Distances are not available.';

  const results = meds.map((m) => {
    let options = data.pharmacies
      .filter((p) => p.stock[m.id] != null)
      .map((p) => ({
        pharmacyId: p.id,
        pharmacy: p.name,
        area: p.area,
        address: p.address,
        landmark: p.landmark,
        hours: p.hours,
        priceNaira: p.stock[m.id],
        ...(place && { distanceKm: Math.round(distanceKm(place, p) * 10) / 10 }),
      }));

    if (place) {
      const near = options.filter((o) => o.distanceKm <= NEAR_KM).sort((a, b) => a.priceNaira - b.priceNaira);
      if (near.length) {
        options = near;
      } else {
        note = `Nothing within ${NEAR_KM} km of ${place.name}; these are the nearest that have it.`;
        options.sort((a, b) => a.distanceKm - b.distanceKm);
      }
    } else {
      options.sort((a, b) => a.priceNaira - b.priceNaira);
    }

    return { medicine: m.name, unit: m.unit, options: options.slice(0, 3) };
  });

  return {
    found: true,
    callerArea: place?.name,
    coverage: 'Pharmacies in and around Ikeja, Lagos only. Distances are straight-line estimates.',
    note,
    results,
  };
}

function pharmacySms(pharmacyId, medicine) {
  const p = data.pharmacies.find((x) => x.id === pharmacyId);
  if (!p) return null;
  const [m] = matchMedicines(medicine).filter((x) => p.stock[x.id] != null);
  const price = m ? `\n${m.name}: N${p.stock[m.id].toLocaleString('en-NG')} (${m.unit})` : '';
  return `MedLine: ${p.name}\n${p.address}, ${p.landmark}\nOpen ${p.hours}${price}`;
}

let smsClient;
async function sendSms(to, body) {
  smsClient ??= twilio(config.twilioAccountSid, config.twilioAuthToken);
  await smsClient.messages.create({ from: config.twilioPhoneNumber, to, body });
}

export const toolDeclarations = [
  {
    name: 'find_medicine',
    description: 'Find which nearby pharmacies have a medicine in stock and what it costs, cheapest first. Use this for any question about where to buy a medicine or its price. Never guess prices.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicine: { type: Type.STRING, description: 'The medicine as the caller said it, brand or generic, e.g. "Augmentin" or "paracetamol".' },
        area: { type: Type.STRING, description: 'Area, street or landmark where the caller is, e.g. "Allen Avenue" or "Ogba". Reuse the area they gave earlier in the call. Leave out only if they never said.' },
      },
      required: ['medicine'],
    },
  },
  {
    name: 'text_pharmacy_details',
    description: 'Text the caller the pharmacy name, address, landmark, opening hours and the medicine price. Only use after the caller says yes to receiving a text.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        pharmacy_id: { type: Type.STRING, description: 'pharmacyId from find_medicine results.' },
        medicine: { type: Type.STRING, description: 'The medicine the caller asked about.' },
      },
      required: ['pharmacy_id', 'medicine'],
    },
  },
  {
    name: 'end_call',
    description: 'Hang up. Use only after the caller is done and you have said goodbye.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
];

// context: { callerNumber, smsSent, endRequested } — one per call.
export function createToolRunner(context) {
  return async function runTool(name, args) {
    switch (name) {
      case 'find_medicine': {
        const result = findMedicine(args);
        // Kept for returning-caller memory.
        if (result.callerArea) context.area = result.callerArea;
        const top = result.found ? result.results[0] : null;
        if (top && context.searches) {
          context.searches = context.searches.filter((x) => x.medicine !== top.medicine);
          context.searches.push({
            medicine: top.medicine,
            pharmacy: top.options[0]?.pharmacy,
            priceNaira: top.options[0]?.priceNaira,
            at: new Date().toISOString(),
          });
        }
        return result;
      }

      case 'text_pharmacy_details': {
        const body = pharmacySms(args.pharmacy_id, args.medicine);
        if (!body) return { sent: false, reason: 'Unknown pharmacy_id.' };
        if (context.smsSent >= config.maxSmsPerCall) return { sent: false, reason: 'Text limit for this call reached.' };
        if (context.simulateSms) {
          console.log(`[sms simulated]\n${body}`);
          return { sent: true, simulated: true };
        }
        if (!context.callerNumber) return { sent: false, reason: 'No phone number for this caller (browser call).' };
        if (!config.twilioAccountSid || !config.twilioAuthToken || !config.twilioPhoneNumber) {
          return { sent: false, reason: 'Texting is not set up on this server.' };
        }
        try {
          await sendSms(context.callerNumber, body);
          context.smsSent += 1;
          return { sent: true };
        } catch (err) {
          console.error('SMS failed:', err.message);
          return { sent: false, reason: 'The text could not be sent.' };
        }
      }

      case 'end_call':
        context.endRequested = true;
        return { ok: true };

      default:
        return { error: `Unknown tool ${name}` };
    }
  };
}
