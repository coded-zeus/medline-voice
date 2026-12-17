import { answerReservation } from './reservations.js';
import { bestMedicine, medicines, pharmacyByPhone, setStock, naira } from './data.js';

// Texts that pharmacies send to the MedLine number:
//   YES 4821 / NO 4821        answer a reservation request
//   PRICE AUGMENTIN 6500      set a price (also marks it in stock)
//   OUT FLAGYL                mark something out of stock
// Returns the reply to text back, or null to stay silent.

const HELP = 'MedLine commands:\nPRICE AUGMENTIN 6500 - update a price\nOUT FLAGYL - out of stock\nYES 1234 or NO 1234 - answer a request to hold a medicine';

function findOne(words) {
  const { medicine, candidates } = bestMedicine(words);
  if (medicine) return { medicine };
  if (candidates.length) return { error: `MedLine: which one? ${candidates.slice(0, 6).map((m) => m.name).join(', ')}. Use the full name, e.g. PRICE ${candidates[0].name.toUpperCase()} 5000` };
  return { error: `MedLine: we don't list "${words}" yet. We list, for example: ${[...new Set(medicines.map((m) => m.name.split(' ')[0]))].slice(0, 12).join(', ')}.` };
}

export async function handleInboundText(from, body) {
  const text = String(body ?? '').trim().replace(/\s+/g, ' ');

  const answer = text.match(/^(yes|y|ok|okay|no|n)\b[\s.,!:-]*(\d{4})?\b/i);
  if (answer) return answerReservation(from, !/^n/i.test(answer[1]), answer[2]);

  // Only registered pharmacies can change prices. Anyone else gets no reply, which costs nothing.
  if (String(from).startsWith('web:')) return null;
  const pharmacy = pharmacyByPhone(from);
  if (!pharmacy) return null;
  // Pharmacies loaded from their own websites never signed up, so a text cannot change their prices.
  if (pharmacy.listed) return `MedLine: prices for ${pharmacy.name} come from its website and cannot be changed by text. Reply YES or NO with the 4-digit code to answer a request.`;

  const price = text.match(/^(?:price|in)\s+(.+?)\s+(?:n|₦|ngn)?\s*([\d,]+)(?:\s*naira)?$/i);
  if (price) {
    const { medicine, error } = findOne(price[1]);
    if (error) return error;
    const amount = Number(price[2].replace(/,/g, ''));
    if (!(amount >= 50 && amount <= 2_000_000)) return `MedLine: ${price[2]} doesn't look like a price. Example: PRICE ${medicine.name.split(' ')[0].toUpperCase()} 6500`;
    setStock(pharmacy.id, medicine.id, amount);
    return `MedLine: updated. ${medicine.name} (${medicine.unit}) is now ${naira(amount)} at ${pharmacy.name}.`;
  }

  const out = text.match(/^out(?: of stock)?\s+(.+)$/i);
  if (out) {
    const { medicine, error } = findOne(out[1]);
    if (error) return error;
    setStock(pharmacy.id, medicine.id, null);
    return `MedLine: updated. ${medicine.name} is out of stock at ${pharmacy.name}. Text PRICE ${medicine.name.split(' ')[0].toUpperCase()} and the price when it's back.`;
  }

  return HELP;
}
