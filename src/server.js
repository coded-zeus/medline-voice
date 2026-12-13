import { createServer } from 'node:http';
import express from 'express';
import { WebSocketServer } from 'ws';
import twilio from 'twilio';
import { config } from './config.js';
import { medicineHints } from './tools.js';
import { CallSession } from './session.js';
import { recall, greetingFor } from './memory.js';
import { handleInboundText } from './inbound.js';
import { medicines, areas } from './data.js';
import { isWebId, subscribe } from './live.js';

const escapeXml = (s) => String(s).replace(/[<>&"']/g, (c) =>
  ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

function isFromTwilio(signature, urls, params = {}) {
  if (!config.validateTwilioSignature) return true;
  if (!signature || !config.twilioAuthToken) return false;
  return urls.some((url) => twilio.validateRequest(config.twilioAuthToken, signature, url, params));
}

const app = express();
app.set('trust proxy', true);
app.use(express.urlencoded({ extended: false }));
app.use(express.json({ limit: '2kb' }));
app.use(express.static(new URL('../public', import.meta.url).pathname));

app.get('/health', (_req, res) => res.send('ok'));

// Short-lived token that lets the browser page place one call to MedLine.
const tokenLog = new Map(); // ip -> timestamps of recent tokens
app.get('/token', (req, res) => {
  const { twilioAccountSid, twilioApiKeySid, twilioApiKeySecret, twimlAppSid } = config;
  if (!twilioAccountSid || !twilioApiKeySid || !twilioApiKeySecret || !twimlAppSid) {
    return res.status(503).json({ error: 'Browser calling is not set up on this server yet.' });
  }

  const hourAgo = Date.now() - 60 * 60 * 1000;
  const recent = (tokenLog.get(req.ip) ?? []).filter((t) => t > hourAgo);
  if (recent.length >= config.maxBrowserCallsPerHour) {
    return res.status(429).json({ error: 'Too many calls from this connection. Try again later.' });
  }
  tokenLog.set(req.ip, [...recent, Date.now()]);

  const { AccessToken } = twilio.jwt;
  const token = new AccessToken(twilioAccountSid, twilioApiKeySid, twilioApiKeySecret, {
    // The page keeps a random id in the browser so MedLine can remember a returning visitor.
    identity: `web-${/^[a-z0-9]{8,32}$/.test(req.query.id ?? '') ? req.query.id : Math.random().toString(36).slice(2, 12)}`,
    ttl: 600,
  });
  token.addGrant(new AccessToken.VoiceGrant({ outgoingApplicationSid: twimlAppSid, incomingAllow: false }));
  res.json({ token: token.toJwt() });
});

// "ng" for callers in Nigeria, "abroad" for everyone else. The web page says which, based on the
// browser's time zone (and a switch on the page); phone callers by their number.
function callerRegion(body) {
  if (['ng', 'abroad'].includes(body.region)) return body.region;
  return /^\+234/.test(body.From ?? '') ? 'ng' : 'abroad';
}

// Twilio calls this when someone dials the number. Point the number's "A call comes in" webhook here.
app.post('/voice', (req, res) => {
  const host = config.publicHost ?? req.headers.host;
  if (!isFromTwilio(req.get('X-Twilio-Signature'), [`https://${host}${req.originalUrl}`], req.body)) {
    return res.status(403).send('Forbidden');
  }

  const region = callerRegion(req.body);
  const [provider, sttLanguage] = (region === 'ng' ? config.sttNigeria : config.sttAbroad).split(':');
  const greeting = greetingFor(recall(req.body.From), region === 'ng' ? config.welcomeGreeting : config.welcomeGreetingAbroad);
  const attrs = {
    url: `wss://${host}/ws`,
    welcomeGreeting: greeting,
    language: 'en-US',
    ...(provider && { transcriptionProvider: provider }),
    ...(sttLanguage && { transcriptionLanguage: sttLanguage }),
    interruptible: 'any',
    hints: medicineHints.join(','),
    ...(config.ttsProvider && { ttsProvider: config.ttsProvider }),
    ...(config.ttsVoice && { voice: config.ttsVoice }),
  };
  const attrString = Object.entries(attrs).map(([k, v]) => `${k}="${escapeXml(v)}"`).join(' ');

  res.type('text/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay ${attrString}><Parameter name="region" value="${region}"/><Parameter name="greeting" value="${escapeXml(greeting)}"/></ConversationRelay></Connect></Response>`,
  );
});

// Texts to the MedLine number: pharmacies answering reservations and updating prices.
// Point the number's "A message comes in" webhook here (and the WhatsApp sender's, if used).
app.post('/sms', async (req, res) => {
  const host = config.publicHost ?? req.headers.host;
  if (!isFromTwilio(req.get('X-Twilio-Signature'), [`https://${host}${req.originalUrl}`], req.body)) {
    return res.status(403).send('Forbidden');
  }
  let reply = null;
  try {
    reply = await handleInboundText(req.body.From, req.body.Body);
  } catch (err) {
    console.error('[sms] failed:', err.message);
  }
  console.log(`[sms] from ...${String(req.body.From).slice(-4)}: ${req.body.Body}`);
  res.type('text/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${reply ? `<Message>${escapeXml(reply)}</Message>` : ''}</Response>`,
  );
});

// Live captions, results and the on-screen pharmacy phone for browser calls.
app.get('/live', (req, res) => {
  if (!isWebId(req.query.id)) return res.status(400).end();
  subscribe(req.query.id, res);
});

// The on-screen pharmacy phone answering a reservation (browser demo only, never a real pharmacy).
app.post('/demo/pharmacy-reply', async (req, res) => {
  const { id, code, answer } = req.body ?? {};
  if (!isWebId(id) || !/^\d{4}$/.test(code ?? '') || !['YES', 'NO'].includes(answer)) return res.status(400).json({ error: 'Bad request' });
  const reply = await handleInboundText(`web:${id}`, `${answer} ${code}`);
  res.json({ reply });
});

// The pharmacy survey form (public/survey.html) gets its medicine and area lists here.
app.get('/survey/options.json', (_req, res) => {
  res.json({
    medicines: medicines.map(({ id, name, unit }) => ({ id, name, unit })),
    areas: areas.map((a) => a.name),
  });
});
app.get('/survey', (_req, res) => res.redirect('/survey.html'));

const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws')) return socket.destroy();

  const host = config.publicHost ?? req.headers.host;
  // Twilio signs the handshake URL; accept either scheme until confirmed on a live call.
  const urls = [`wss://${host}${req.url}`, `https://${host}${req.url}`];
  if (!isFromTwilio(req.headers['x-twilio-signature'], urls)) {
    console.warn('Rejected WebSocket without a valid Twilio signature');
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
});

wss.on('connection', (ws) => {
  const session = new CallSession((msg) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  });
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return console.error('Bad message from Twilio');
    }
    session.handle(msg);
  });
  ws.on('close', () => session.close());
});

server.listen(config.port, () => {
  console.log(`MedLine listening on port ${config.port}`);
  if (!config.geminiApiKey) console.warn('GEMINI_API_KEY is not set.');
  if (!config.validateTwilioSignature) console.warn('Twilio signature checks are OFF. Local testing only.');
});
