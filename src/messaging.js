import twilio from 'twilio';
import { config } from './config.js';

let client;
async function twilioSend({ to, body, channel }) {
  client ??= twilio(config.twilioAccountSid, config.twilioAuthToken);
  const whatsapp = channel === 'whatsapp';
  await client.messages.create({
    from: whatsapp ? `whatsapp:${config.twilioWhatsAppFrom}` : config.twilioPhoneNumber,
    to: whatsapp ? `whatsapp:${to}` : to,
    body,
  });
}

let transport = twilioSend;

// Text mode and tests swap in their own sender so nothing is really sent.
export function setTransport(fn) {
  transport = fn;
}

export const canText = () => transport !== twilioSend ||
  Boolean(config.twilioAccountSid && config.twilioAuthToken && config.twilioPhoneNumber);

// Callers always get SMS, since they are on a basic phone. Pharmacies can use WhatsApp.
export async function sendText(to, body, { toPharmacy = false } = {}) {
  const channel = toPharmacy ? config.pharmacyChannel : 'sms';
  await transport({ to, body, channel });
}
