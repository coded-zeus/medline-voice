import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const firstExisting = (...files) => files.find((f) => f && existsSync(f)) ?? files.at(-1);
const dataDir = process.env.DATA_DIR || here('../.data');

export const config = {
  port: Number(process.env.PORT || 8080),
  // Public host Twilio reaches you on, without protocol, e.g. "abc123.ngrok-free.app".
  // Render sets RENDER_EXTERNAL_HOSTNAME automatically.
  publicHost: process.env.PUBLIC_HOST || process.env.RENDER_EXTERNAL_HOSTNAME,

  geminiApiKey: process.env.GEMINI_API_KEY,
  // Check the exact model names available to your key in Google AI Studio.
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  // Used when the main model is busy (503) or rate limited (429).
  geminiFallbackModel: process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite',
  // Low thinking keeps replies fast enough for a phone call. MINIMAL is not supported by every model.
  geminiThinkingLevel: process.env.GEMINI_THINKING_LEVEL || 'MINIMAL',
  // Give up on a slow model reply so the caller is not left in silence.
  geminiTimeoutMs: Number(process.env.GEMINI_TIMEOUT_MS || 12000),

  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID,
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN,
  twilioPhoneNumber: process.env.TWILIO_PHONE_NUMBER,

  // For calling from the browser (public/index.html). Create an API key and a TwiML App in the Twilio Console.
  twilioApiKeySid: process.env.TWILIO_API_KEY_SID,
  twilioApiKeySecret: process.env.TWILIO_API_KEY_SECRET,
  twimlAppSid: process.env.TWIML_APP_SID,
  // Limits that protect your credit from abuse of the public demo.
  maxCallSeconds: Number(process.env.MAX_CALL_SECONDS || 300),
  maxBrowserCallsPerHour: Number(process.env.MAX_BROWSER_CALLS_PER_HOUR || 6),

  // Reject requests without a valid Twilio signature. Only turn off for local testing.
  validateTwilioSignature: process.env.VALIDATE_TWILIO_SIGNATURE !== 'false',

  // Optional: pick a different TTS voice (see Twilio's Conversation Relay voice docs).
  ttsProvider: process.env.TTS_PROVIDER,
  ttsVoice: process.env.TTS_VOICE,

  // Callers in Nigeria (+234 numbers, or the web page used from Nigeria) hear that Pidgin is welcome.
  // Everyone else, such as judges abroad, gets plain English and a hint about Lagos areas.
  welcomeGreeting: process.env.WELCOME_GREETING ||
    'Hello, this is MedLine! Talk to me in English or Pidgin. Which medicine you dey find, and which area you dey?',
  welcomeGreetingAbroad: process.env.WELCOME_GREETING_ABROAD ||
    'Hello, this is MedLine. I find medicines at pharmacies near you in Lagos, Nigeria. Which medicine are you looking for? If you are not in Lagos, just say Allen Avenue.',

  // Speech recognition as "Provider:language" (Google or Deepgram). Set either to "" for Twilio's default.
  sttNigeria: process.env.STT_NIGERIA ?? 'Deepgram:en-US',
  sttAbroad: process.env.STT_ABROAD ?? 'Deepgram:en-US',

  maxSmsPerCall: 2,

  // Pharmacies and prices. Survey data from scripts/import-survey.js comes first, then the real
  // pharmacies and their listed prices from scripts/fetch-listed-prices.js, then the made-up sample.
  dataFile: process.env.DATA_FILE || firstExisting(here('../data/pharmacies.json'), here('../data/listed-pharmacies.json'), here('../data/sample-pharmacies.json')),
  // Pharmacy phone numbers, kept out of git. On Render, upload as a Secret File.
  phonesFile: process.env.PHARMACY_PHONES_FILE || firstExisting('/etc/secrets/pharmacy-phones.json', here('../data/pharmacy-phones.json')),

  // Files the server writes. Not committed to git. On Render's free plan they reset on each deploy.
  memoryFile: process.env.MEMORY_FILE || `${dataDir}/callers.json`,
  updatesFile: `${dataDir}/price-updates.json`,
  reservationsFile: `${dataDir}/reservations.json`,

  // Reservations: MedLine texts the pharmacy, the pharmacy replies YES or NO.
  // For demos and testing, send every pharmacy text to this number instead of the real pharmacy.
  // Texts from this number also act as the pharmacy DEMO_PHARMACY_ID (for PRICE and OUT updates).
  demoPharmacyPhone: process.env.DEMO_PHARMACY_PHONE,
  demoPharmacyId: process.env.DEMO_PHARMACY_ID,
  // "sms" or "whatsapp". WhatsApp needs TWILIO_WHATSAPP_FROM, e.g. the sandbox number +14155238886.
  pharmacyChannel: process.env.PHARMACY_CHANNEL || 'sms',
  twilioWhatsAppFrom: process.env.TWILIO_WHATSAPP_FROM,
  // Tell the caller if the pharmacy has not answered by then.
  reservationReplyMinutes: Number(process.env.RESERVATION_REPLY_MINUTES || 15),
  maxReservationsPerCallerPerDay: 3,
};
