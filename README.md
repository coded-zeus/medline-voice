# MedLine

A phone line anyone in Lagos can call, from any phone and without data, to find which nearby pharmacy has a medicine in stock and what it costs. The agent answers in plain Nigerian English, reads out the cheapest options, and can text the caller the address.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

> The pharmacy names, addresses and prices in `data/pharmacies.json` are sample data for the demo. They do not describe real businesses.

## How it works

```
Caller ──phone──▶ Twilio number ──POST /voice──▶ this server returns <ConversationRelay>
                       │
                       └── Conversation Relay (speech-to-text, text-to-speech, interruptions)
                                   │  WebSocket /ws  (text in, text out)
                                   ▼
                             CallSession ──▶ Gemini (function calling)
                                                 ├─ find_medicine        → pharmacy data
                                                 ├─ text_pharmacy_details → Twilio SMS to the caller
                                                 └─ end_call             → hang up
```

- `src/server.js` serves the TwiML and the WebSocket, and checks Twilio's request signatures.
- `src/session.js` handles one call: streams the reply token by token and stops when the caller interrupts.
- `src/agent.js` holds the conversation and the Gemini tool-calling loop.
- `src/tools.js` searches the pharmacy data and sends SMS. The SMS text is built on the server, never by the model, and only goes to the caller's own number.
- `src/memory.js` remembers returning callers: their area and last few searches. Callers are stored under a hash, never their phone number.

The agent only gives prices, stock and locations. It never gives medical advice, and points emergencies to 112.

## Run it

Requires Node 22 or newer.

1. `npm install`
2. `cp .env.example .env` and fill it in:
   - `GEMINI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey). Check which model names your key can use and set `GEMINI_MODEL`.
   - Your Twilio Account SID, Auth Token and phone number.
3. Try it by typing first, which costs no Twilio credit: `npm run chat`
4. Start a tunnel, for example `ngrok http 8080`, and put the host (without `https://`) in `PUBLIC_HOST`.
5. `npm run dev`
6. In the Twilio Console, open your phone number and set **A call comes in** to Webhook, `https://<PUBLIC_HOST>/voice`, HTTP POST.
7. Call the number.

### Call from the browser

Browser calls cost less than phone calls, and anyone can try MedLine without dialling a US number.

1. In the Twilio Console, create an API key (Account > API keys & tokens) and put its SID and secret in `TWILIO_API_KEY_SID` and `TWILIO_API_KEY_SECRET`.
2. Create a TwiML App (Voice > TwiML Apps) with Voice Request URL `https://<PUBLIC_HOST>/voice`, HTTP POST. Put its SID in `TWIML_APP_SID`.
3. Open `https://<PUBLIC_HOST>/` and press **Call MedLine**.

Calls end after `MAX_CALL_SECONDS` (default 5 minutes), and each connection can start at most `MAX_BROWSER_CALLS_PER_HOUR` calls (default 6), so a public demo cannot drain your credit. Browser callers have no phone number, so MedLine reads the address out instead of texting it.

Run the tests with `npm test`.

## Deploy on Render (free)

1. On [Render](https://render.com), choose **New**, then **Blueprint**, and pick this repo. It reads `render.yaml`.
2. Fill in the secret settings it asks for (Gemini key, Twilio details, voice ID).
3. Point your Twilio number and TwiML App at `https://<your-app>.onrender.com/voice`.
4. Free Render services sleep after 15 minutes without traffic, which would make the first call slow. Add a free monitor at [UptimeRobot](https://uptimerobot.com) that opens `https://<your-app>.onrender.com/health` every 5 minutes to keep it awake.

Caller memory lives in a file, and free Render services lose files when they restart or redeploy, so memory resets then.

## License

MIT
