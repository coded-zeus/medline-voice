import { randomInt } from 'node:crypto';
import { config } from './config.js';
import { jsonStore } from './store.js';
import { sendText, canText } from './messaging.js';
import { emit } from './live.js';
import { matchMedicines, pharmacyById, phoneOf, stockOf, toE164, naira, lagosTime } from './data.js';

// A caller asks MedLine to have a pharmacy hold a medicine. MedLine texts the pharmacy, the
// pharmacy replies YES or NO with a 4-digit code, and the caller hears back by text, or on the
// call if they are still on the line.

const store = jsonStore(config.reservationsFile, { list: [] });
const list = () => store.get().list;
const live = new Map(); // reservation id -> function the live call uses to speak an update
const timers = new Map();

const DAY = 86_400_000;

// Browser demos use an on-screen pharmacy phone, addressed as "web:<id>", instead of SMS.
const address = (from) => (String(from ?? '').startsWith('web:') ? String(from) : toE164(from));
const webIdOf = (r) => (r.sentTo.startsWith('web:') ? r.sentTo.slice(4) : null);

function showOnScreen(r) {
  const id = webIdOf(r);
  if (id) emit(id, { type: 'reservation', status: r.status, code: r.code, pharmacy: r.pharmacyName, medicine: r.medicineName });
}

function newCode() {
  const open = new Set(list().filter((r) => r.status === 'waiting').map((r) => r.code));
  let code;
  do code = String(randomInt(1000, 10000)); while (open.has(code));
  return code;
}

async function textCaller(r, body) {
  if (!r.callerNumber) return;
  try {
    await sendText(r.callerNumber, body);
  } catch (err) {
    console.error('[reservation] could not text caller:', err.message);
  }
}

function tellLiveCall(r) {
  const speak = live.get(r.id);
  if (!speak) return;
  try {
    speak(r);
  } catch (err) {
    console.error('[reservation] could not update live call:', err.message);
  }
}

function finish(r, status) {
  r.status = status;
  r.repliedAt = new Date().toISOString();
  store.save();
  clearTimeout(timers.get(r.id));
  timers.delete(r.id);
}

async function noReply(id) {
  const r = list().find((x) => x.id === id);
  if (!r || r.status !== 'waiting') return;
  finish(r, 'no_reply');
  showOnScreen(r);
  const phone = r.pharmacyPhoneForCaller ? ` You can call them on ${r.pharmacyPhoneForCaller}.` : '';
  await textCaller(r, `MedLine: ${r.pharmacyName} has not replied about your ${r.medicineName} yet, so it is not held for you.${phone}`);
  tellLiveCall(r);
  live.delete(r.id);
}

function startTimer(r) {
  const due = new Date(r.createdAt).getTime() + config.reservationReplyMinutes * 60_000;
  const t = setTimeout(() => noReply(r.id), Math.max(0, due - Date.now()));
  t.unref?.();
  timers.set(r.id, t);
}

// Requests still waiting when the server restarted.
for (const r of list()) if (r.status === 'waiting') startTimer(r);

// onUpdate(reservation) is called when the pharmacy answers, while the caller is still on the line.
export async function createReservation({ pharmacyId, medicine, quantity = 1, arrivingInMinutes = 60, callerNumber, webId, onUpdate }) {
  const pharmacy = pharmacyById(pharmacyId);
  if (!pharmacy) return { ok: false, reason: 'Unknown pharmacy_id.' };
  const stock = stockOf(pharmacy);
  const [med] = matchMedicines(medicine).filter((m) => stock[m.id]);
  if (!med) return { ok: false, reason: `${pharmacy.name} does not list that medicine.` };

  // Demo mode sends every pharmacy text to one test phone. Otherwise only real phone callers can
  // reserve, so nobody on the web page can send texts to real pharmacies.
  // Browser calls never text anyone: the request shows on the caller's screen, where they play the
  // pharmacy. Phone calls text the demo phone if set, otherwise the pharmacy itself.
  const onScreen = !callerNumber && webId;
  const demo = toE164(config.demoPharmacyPhone);
  const to = onScreen ? `web:${webId}` : demo ?? phoneOf(pharmacy);
  if (!to) return { ok: false, reason: `${pharmacy.name} does not take reservations by text yet. Offer to text the address instead.` };
  if (!onScreen && !demo && !callerNumber) return { ok: false, reason: 'Reservations need a phone call, so we can text the confirmation. This is a browser call.' };
  if (!onScreen && !canText()) return { ok: false, reason: 'Texting is not set up on this server.' };

  if (callerNumber) {
    const today = list().filter((r) => r.callerNumber === callerNumber && Date.now() - new Date(r.createdAt) < DAY);
    if (today.length >= config.maxReservationsPerCallerPerDay) return { ok: false, reason: 'This caller has reached the limit of reservations for today.' };
  }

  const qty = Math.min(Math.max(1, Math.round(Number(quantity) || 1)), 5);
  const minutes = Math.min(Math.max(10, Math.round(Number(arrivingInMinutes) || 60)), 240);
  const r = {
    id: `${Date.now().toString(36)}${randomInt(1000)}`,
    code: newCode(),
    pharmacyId: pharmacy.id,
    pharmacyName: pharmacy.name,
    pharmacyAddress: `${pharmacy.address}, ${pharmacy.landmark}`,
    // Only real pharmacy numbers are shared with callers, never the demo phone.
    pharmacyPhoneForCaller: demo || onScreen ? null : phoneOf(pharmacy)?.replace(/^\+234/, '0'),
    medicineName: med.name,
    unit: med.unit,
    priceNaira: stock[med.id].price,
    quantity: qty,
    arriveBy: new Date(Date.now() + minutes * 60_000).toISOString(),
    callerNumber: callerNumber ?? null,
    sentTo: to,
    status: 'waiting',
    createdAt: new Date().toISOString(),
  };

  const ask = `MedLine: a customer wants ${qty} x ${med.name} (${med.unit}) at ${naira(r.priceNaira)}, arriving by ${lagosTime(r.arriveBy)}. Reply YES ${r.code} to hold it for them, or NO ${r.code} if you can't.`;
  try {
    if (onScreen) emit(webId, { type: 'pharmacy-message', pharmacy: pharmacy.name, code: r.code, text: ask });
    else await sendText(to, ask, { toPharmacy: true });
  } catch (err) {
    console.error('[reservation] could not text pharmacy:', err.message);
    return { ok: false, reason: 'The message to the pharmacy could not be sent.' };
  }

  list().push(r);
  store.save();
  startTimer(r);
  if (onUpdate) live.set(r.id, onUpdate);
  console.log(`[reservation ${r.code}] ${qty} x ${med.name} at ${pharmacy.name}`);
  return {
    ok: true,
    status: 'waiting for the pharmacy to reply',
    pharmacy: pharmacy.name,
    medicine: med.name,
    holdUntil: lagosTime(r.arriveBy),
    callerWillGetText: Boolean(callerNumber),
    ...(onScreen && { note: 'Browser demo: the request is on the caller\'s screen, where they play the pharmacy. Tell them to tap YES or NO on the pharmacy phone.' }),
    // Pharmacies loaded from their websites never signed up, so their holds only ever go to the test phone.
    ...(!onScreen && pharmacy.listed && { demoOnly: true }),
    replyExpectedWithinMinutes: config.reservationReplyMinutes,
  };
}

// The call ended, so updates can only go by text from now on.
export function forgetLiveCall(onUpdate) {
  for (const [id, fn] of live) if (fn === onUpdate) live.delete(id);
}

// A pharmacy answered YES or NO. Returns the text to send back to the pharmacy, or null.
export async function answerReservation(fromPhone, yes, code) {
  const from = address(fromPhone);
  // Someone we never texted: stay silent so random texts cost nothing.
  if (!list().some((r) => r.sentTo === from)) return null;
  let open = list().filter((r) => r.status === 'waiting' && r.sentTo === from);
  if (code) open = open.filter((r) => r.code === code);
  if (open.length === 0) {
    return code ? `MedLine: there is no open request with code ${code}. It may have expired.` : 'MedLine: you have no open requests right now.';
  }
  if (open.length > 1) {
    return `MedLine: you have ${open.length} open requests. Please reply YES or NO with the 4-digit code, for example YES ${open[0].code}.`;
  }

  const [r] = open;
  finish(r, yes ? 'confirmed' : 'declined');
  console.log(`[reservation ${r.code}] ${r.status}`);
  showOnScreen(r);
  if (yes) {
    await textCaller(r, `MedLine: ${r.pharmacyName} is holding ${r.quantity} x ${r.medicineName} for you until ${lagosTime(r.arriveBy)}. Price ${naira(r.priceNaira)}. ${r.pharmacyAddress}.`);
  } else {
    await textCaller(r, `MedLine: sorry, ${r.pharmacyName} can't hold ${r.medicineName} for you right now. Call MedLine again and we'll find another pharmacy.`);
  }
  tellLiveCall(r);
  live.delete(r.id);

  return yes
    ? `MedLine: thank you! The customer has been told you're holding it until ${lagosTime(r.arriveBy)}.`
    : `MedLine: thanks for letting us know. If it's out of stock, text OUT ${r.medicineName.split(' ')[0].toUpperCase()} so we stop sending customers for it.`;
}

// What MedLine says on the call when the pharmacy answers.
export function spokenUpdate(r, pidgin = false) {
  const med = r.medicineName.replace(/\s+\d[\d/]*\s*(mg)?$/i, '');
  if (r.status === 'confirmed') {
    return pidgin
      ? `Good news! ${r.pharmacyName} don reply. Dem go keep your ${med} till ${lagosTime(r.arriveBy)}.`
      : `Good news, ${r.pharmacyName} just replied. They're holding your ${med} until ${lagosTime(r.arriveBy)}.`;
  }
  if (r.status === 'declined') {
    return pidgin
      ? `Sorry o, ${r.pharmacyName} say dem no fit keep am now. You want make I find another pharmacy?`
      : `Sorry, ${r.pharmacyName} just said they can't hold it right now. Should I find you another pharmacy?`;
  }
  return pidgin
    ? `${r.pharmacyName} never reply yet, so dem never keep am for you.`
    : `${r.pharmacyName} hasn't replied yet, so it isn't held for you.`;
}
