import { Type } from '@google/genai';
import { config } from './config.js';
import { medicines, areas, pharmacies, coverage, normalize, matchMedicines, stockOf, ageInWords } from './data.js';
import { createReservation } from './reservations.js';
import { sendText, canText } from './messaging.js';

// Words to help speech recognition catch drug and place names. Areas and brand names go first,
// and the list is cut off so a long medicine list cannot overload the speech service.
const MAX_HINTS = 100;
export const medicineHints = [...new Map(
  pharmacies.map((p) => p.area)
    .concat(medicines.map((m) => m.name.split(' ')[0]))
    .concat(medicines.flatMap((m) => m.aliases))
    .map((w) => [w.toLowerCase(), w]),
).values()].slice(0, MAX_HINTS);

// Pharmacies this close to the caller count as "near"; the cheapest of those comes first.
export const NEAR_KM = 2.5;

const lagosClock = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Lagos' });

// Open right now, in Lagos time. Null when the pharmacy's hours are not known.
// "days" holds any day that differs, like { sun: ["10:00", "21:00"] } or { sun: null } for closed.
// Open all day is "00:00" to "24:00".
export function openNow(pharmacy, now = new Date()) {
  if (!pharmacy.opens || !pharmacy.closes) return null;
  const { weekday, hour, minute } = Object.fromEntries(lagosClock.formatToParts(now).map((p) => [p.type, p.value]));
  const today = pharmacy.days?.[weekday.toLowerCase()];
  if (today === null) return false;
  const [opens, closes] = today ?? [pharmacy.opens, pharmacy.closes];
  const minutes = Number(hour) * 60 + Number(minute);
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return minutes >= toMin(opens) && minutes < toMin(closes);
}

// A pharmacy that is closed now is no use, even if it is cheaper. Chains list one price for
// every branch, so the nearer branch wins a tie.
const openFirstThenCheapest = (a, b) =>
  (b.openNow !== false) - (a.openNow !== false) || a.priceNaira - b.priceNaira || (a.distanceKm ?? 0) - (b.distanceKm ?? 0);

const MAX_MATCHES = 6; // medicines in one answer
const MAX_EXAMPLES = 40; // names offered when nothing matches

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

// Distances the voice can say: "just a few minutes' walk", "about one and a half kilometres".
export function spokenDistance(km) {
  if (km < 0.5) return "just a few minutes' walk";
  const half = Math.max(1, Math.round(km * 2) / 2);
  const whole = Math.floor(half);
  const words = whole <= 10 ? NUMBER_WORDS[whole] : String(whole);
  if (half === 1) return 'about one kilometre';
  return `about ${words}${half % 1 ? ' and a half' : ''} kilometres`;
}

function distanceKm(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Turn what the caller said ("near Ogba market", "Toyin") into a known place with coordinates.
// Whole words only. The longest match wins, then the one said first, so "Ikeja GRA" is not plain
// Ikeja, "Ikota, Lekki" is Ikota, and "VI" is not "village".
function resolveArea(area) {
  const a = ` ${normalize(area)} `;
  if (!a.trim()) return null;
  let best = null;
  for (const x of areas) {
    for (const n of [x.name, ...x.aliases]) {
      const k = ` ${normalize(n)} `;
      if (!a.includes(k) && !k.includes(a)) continue;
      const at = Math.max(a.indexOf(k), 0);
      if (!best || k.length > best.length || (k.length === best.length && at < best.at)) best = { area: x, length: k.length, at };
    }
  }
  return best?.area ?? null;
}

export function findMedicine({ medicine, area }, now = new Date()) {
  // A medicine no pharmacy lists at all is one we do not cover, not one that is out of stock.
  const listed = new Set(pharmacies.flatMap((p) => Object.keys(stockOf(p))));
  const listedSomewhere = (m) => listed.has(m.id);
  const matched = matchMedicines(medicine);
  const meds = matched.some(listedSomewhere) ? matched.filter(listedSomewhere) : matched.filter((m) => pharmacies.some((p) => p.stock[m.id]));
  if (!meds.length) {
    return {
      found: false,
      message: `No medicine matching "${medicine}" in the database.`,
      medicinesWeCover: medicines.filter(listedSomewhere).slice(0, MAX_EXAMPLES).map((m) => m.name),
    };
  }

  // "Vitamin C" or "Benylin" can match dozens. Read out a few, names that start with what was said first.
  const q = normalize(medicine);
  const moreMatches = Math.max(0, meds.length - MAX_MATCHES);
  if (moreMatches) {
    const starts = (m) => normalize(m.name).startsWith(q);
    meds.sort((a, b) => starts(b) - starts(a));
    meds.length = MAX_MATCHES;
  }

  const place = resolveArea(area);
  let note;
  if (area && !place) note = `"${area}" is not an area we know. Ask which part of ${coverage} they are in. Distances are not available.`;
  if (!area) note = `Caller area unknown, so these are the cheapest in ${coverage}. Ask their area to find the nearest. Distances are not available.`;

  const results = meds.map((m) => {
    let options = pharmacies
      .map((p) => [p, stockOf(p)[m.id]])
      .filter(([, item]) => item)
      .map(([p, item]) => ({
        pharmacyId: p.id,
        pharmacy: p.name,
        area: p.area,
        address: p.address,
        landmark: p.landmark,
        hours: p.hours ?? 'not listed, so the caller should confirm before going',
        ...(openNow(p, now) != null && { openNow: openNow(p, now) }),
        priceNaira: item.price,
        ...(p.listed && { listedPrice: true }),
        ...(item.checkedAt && { priceChecked: ageInWords(item.checkedAt) }),
        ...(place && { distanceKm: Math.round(distanceKm(place, p) * 10) / 10, distance: spokenDistance(distanceKm(place, p)) }),
      }));

    if (place) {
      const near = options.filter((o) => o.distanceKm <= NEAR_KM).sort(openFirstThenCheapest);
      if (near.length) {
        // Scarce medicines: also show the nearest ones further out, so "anything cheaper?" has an answer.
        const farther = options.filter((o) => o.distanceKm > NEAR_KM).sort((a, b) => a.distanceKm - b.distanceKm)
          .slice(0, Math.max(0, 3 - near.length)).map((o) => ({ ...o, fartherAway: true }));
        options = [...near, ...farther];
      } else {
        note = `Nothing within ${NEAR_KM} km of ${place.name}; these are the nearest that have it.`;
        options.sort((a, b) => a.distanceKm - b.distanceKm);
      }
    } else {
      options.sort(openFirstThenCheapest);
    }

    // Always include the nearest one, so "which is closest?" has a true answer.
    const top = options.slice(0, 3);
    if (place && options.length) {
      const nearest = options.reduce((a, b) => (b.distanceKm < a.distanceKm ? b : a));
      if (!top.includes(nearest)) top.push(nearest);
      top[top.indexOf(nearest)] = { ...nearest, closest: true };
    }
    return { medicine: m.name, unit: m.unit, options: top };
  });

  // "Augmentin" matches both strengths. Keep the ones somebody has; say so only if nobody has any.
  const inStock = results.filter((r) => r.options.length);
  if (!inStock.length) note = `No pharmacy we cover has ${meds.map((m) => m.name).join(' or ')} in stock right now.`;

  return {
    found: true,
    callerArea: place?.name,
    coverage: `Pharmacies in and around ${coverage} only. Distances are straight-line estimates.`,
    note,
    ...(moreMatches && { moreMatches: `${moreMatches} more medicines match "${medicine}". Ask the caller for the exact name, strength or form.` }),
    results: inStock.length ? inStock : results,
  };
}

function pharmacySms(pharmacyId, medicine) {
  const p = pharmacies.find((x) => x.id === pharmacyId);
  if (!p) return null;
  const stock = stockOf(p);
  const [m] = matchMedicines(medicine).filter((x) => stock[x.id]);
  const price = m ? `\n${m.name}: N${stock[m.id].price.toLocaleString('en-NG')} (${m.unit})` : '';
  return `MedLine: ${p.name}\n${p.address}, ${p.landmark}${p.hours ? `\nOpen ${p.hours}` : ''}${price}`;
}

export const toolDeclarations = [
  {
    name: 'find_medicine',
    description: 'Find which nearby pharmacies have a medicine in stock and what it costs, cheapest first. Use this for any question about where to buy a medicine or its price. Never guess prices.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicine: { type: Type.STRING, description: 'The medicine as the caller said it, brand or generic, e.g. "Augmentin" or "paracetamol".' },
        area: { type: Type.STRING, description: 'Area, street or landmark where the caller is, e.g. "Allen Avenue", "Surulere" or "Lekki Phase 1". Reuse the area they gave earlier in the call. Leave out only if they never said.' },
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
    name: 'reserve_medicine',
    description: 'Text the pharmacy asking them to hold the medicine for the caller. The pharmacy replies by text, usually within minutes. Only use after the caller clearly says yes to reserving.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        pharmacy_id: { type: Type.STRING, description: 'pharmacyId from find_medicine results.' },
        medicine: { type: Type.STRING, description: 'The medicine to hold.' },
        quantity: { type: Type.NUMBER, description: 'How many packs. Default 1.' },
        arriving_in_minutes: { type: Type.NUMBER, description: 'Roughly when the caller will get there, in minutes. Default 60.' },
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

const GOODBYE = /\b(bye|goodbye|that'?s all|that is all|thank(s| you)|thanks a lot|no(pe)?,? (that'?s|i'?m) (fine|good|okay|ok)|i'?m (fine|good|okay|ok|done)|nothing else|e don do|na all|i don hear|okay|ok|alright|cool|later|no)\b/i;
const STILL_ASKING = /\?|\b(what|wetin|how|which|where|when|why|who|can you|abeg|pain|sick|help|need|find|price|much)\b/i;

// True when the caller's last words could reasonably end the call.
export function soundsLikeGoodbye(text) {
  if (text == null) return true; // nothing to go on (e.g. tests), so trust the model
  return GOODBYE.test(text) && !STILL_ASKING.test(text);
}

// context: { callerNumber, smsSent, endRequested, reserved, onReservationUpdate } — one per call.
export function createToolRunner(context) {
  return async function runTool(name, args) {
    switch (name) {
      case 'find_medicine': {
        const result = findMedicine(args);
        if (result.found) context.emit?.({ type: 'results', area: result.callerArea, results: result.results });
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
        if (!canText()) return { sent: false, reason: 'Texting is not set up on this server.' };
        try {
          await sendText(context.callerNumber, body);
          context.smsSent += 1;
          return { sent: true };
        } catch (err) {
          console.error('SMS failed:', err.message);
          return { sent: false, reason: 'The text could not be sent.' };
        }
      }

      case 'reserve_medicine': {
        if (context.reserved) return { ok: false, reason: 'Only one reservation per call.' };
        const result = await createReservation({
          pharmacyId: args.pharmacy_id,
          medicine: args.medicine,
          quantity: args.quantity,
          arrivingInMinutes: args.arriving_in_minutes,
          callerNumber: context.callerNumber,
          webId: context.webId,
          onUpdate: context.onReservationUpdate,
        });
        if (result.ok) context.reserved = true;
        return result;
      }

      case 'end_call':
        // Hanging up on someone mid-question is worse than asking once more.
        if (!soundsLikeGoodbye(context.lastCallerText)) {
          return { ok: false, reason: 'The caller has not said goodbye. Do not say goodbye. Answer them, or ask if there is anything else.' };
        }
        context.endRequested = true;
        return { ok: true };

      default:
        return { error: `Unknown tool ${name}` };
    }
  };
}
