# MedLine

A phone line anyone in Lagos can call, from any phone and without data, to find which nearby pharmacy has a medicine in stock and what it costs. The agent answers in plain Nigerian English or Pidgin, reads out the cheapest options, texts the caller the address, and can ask the pharmacy to hold the medicine for them. Pharmacies keep their prices up to date by text.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

> MedLine ships with `data/listed-pharmacies.json`: 29 real pharmacy branches across Lagos (20 HealthPlus branches, 6 Afonchies branches around Ajah and Lekki, Asset Pharmacy in Ikeja, HubPharm in Ketu and Enavec Pharmacy in Festac) with the prices they list on their own websites for 3,393 medicines, read on 16 and 17 December 2026. These are listed prices, not shelf checks, so MedLine says "listed price" and tells callers to confirm at the branch. None of these pharmacies has signed up, so MedLine holds no phone numbers for them and never texts them. See [Listed prices](#listed-prices). Your own survey data goes in `data/pharmacies.json` and takes over when present (see [Pharmacy survey](#pharmacy-survey)). The tests use `data/sample-pharmacies.json`, 14 made-up pharmacies in Ikeja.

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
                                                 ├─ reserve_medicine     → SMS to the pharmacy: "Reply YES 4821"
                                                 └─ end_call             → hang up

Pharmacy ──SMS──▶ Twilio number ──POST /sms──▶ YES/NO answers a reservation (caller is told by SMS,
                                              and on the call if still on the line)
                                              PRICE AUGMENTIN 6500 / OUT FLAGYL update the data
```

- `src/server.js` serves the TwiML and the WebSocket, and checks Twilio's request signatures.
- `src/session.js` handles one call: streams the reply token by token and stops when the caller interrupts.
- `src/agent.js` holds the conversation and the Gemini tool-calling loop.
- `src/tools.js` searches the pharmacy data and sends SMS. The SMS text is built on the server, never by the model, and only goes to the caller's own number.
- `src/reservations.js` texts the pharmacy, matches its YES or NO by a 4-digit code, and tells the caller. One reservation per call and three per caller a day, and browser callers can't text real pharmacies.
- `src/inbound.js` handles texts from pharmacies. Only registered pharmacy numbers can change prices; anyone else gets no reply.
- `src/data.js` loads the medicines, pharmacies and price updates.
- `src/live.js` streams captions, results and the on-screen pharmacy phone to the browser page during a browser call.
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

While you talk, the page shows live captions (with how fast MedLine replied), the search results, and an on-screen pharmacy phone. Reservations from the browser go to that on-screen phone, never by SMS, so you can play the pharmacy and tap YES or NO.

### Callers in Nigeria and abroad

Callers in Nigeria (+234 numbers, or the web page's "Nigeria" switch, which defaults from the browser's time zone) hear that Pidgin is welcome. Everyone else gets plain English, a hint to say "Allen Avenue", and no Pidgin. Speech recognition can be set per region with `STT_NIGERIA` and `STT_ABROAD` (both default to `Deepgram:en-US`, with medicine and Lagos place-name hints). Twilio's default Google model rejects `en-NG`, so don't use `Google:en-NG`.

Calls end after `MAX_CALL_SECONDS` (default 5 minutes), and each connection can start at most `MAX_BROWSER_CALLS_PER_HOUR` calls (default 6), so a public demo cannot drain your credit. Browser callers have no phone number, so MedLine reads the address out instead of texting it.

Run the tests with `npm test`.

### Reservations and price updates by text

1. In the Twilio Console, open your phone number and set **A message comes in** to Webhook, `https://<PUBLIC_HOST>/sms`, HTTP POST.
2. For demos, put your own number in `DEMO_PHARMACY_PHONE`. Every "please hold this" text then goes to you, not a real pharmacy, and texts you send act as the pharmacy `DEMO_PHARMACY_ID`.
3. Reply `YES 1234` or `NO 1234` to a request. Text `PRICE AUGMENTIN 6500` or `OUT FLAGYL` to update the data. In `npm run chat`, type `sms YES 1234` to play the pharmacy.

Without `DEMO_PHARMACY_PHONE`, requests go to the pharmacy's own number from `data/pharmacy-phones.json`, and only callers on a real phone can make them.

Pharmacies in Nigeria may prefer WhatsApp, since replying to a US number by SMS costs them international rates. Set `PHARMACY_CHANNEL=whatsapp` and `TWILIO_WHATSAPP_FROM`, and point the WhatsApp sender's incoming webhook at `/sms` too. Callers always get SMS.

## Pharmacy survey

1. Open `https://<PUBLIC_HOST>/survey` on your phone. Fill in one form per pharmacy; answers stay on the phone.
2. Press **Send my answers** and send the file to yourself.
3. `npm run import-survey -- ~/Downloads/medline-survey-2026-12-14.json` (several files are fine). Add `--coverage "Yaba, Lagos"` if you surveyed somewhere other than Ikeja.
4. It writes `data/pharmacies.json` and prints the price gap for each medicine. Phone numbers go to `data/pharmacy-phones.json`, which is never committed.
5. Restart MedLine. On Render, commit `data/pharmacies.json` and add `pharmacy-phones.json` as a Secret File.

## Listed prices

`data/listed-stores.json` is kept by hand: the areas MedLine knows, each real branch (address, hours, map point, taken from the chain's own store page) and which online listing matches each medicine. `npm run fetch-prices` reads each shop's public product list, slowly, and writes `data/listed-pharmacies.json` with today's date. Only items listed as in stock are kept.

- Check a site's `robots.txt` before adding it. Shops that block crawlers or AI bots are left out.
- A chain lists one online price, so every branch of that chain shows the same price. A branch can charge differently or have none on the shelf.
- Reading a public price list is not permission to republish it. This is fine for a credited demo; get each pharmacy's agreement before running MedLine as a real service.

## Deploy on Render (free)

1. On [Render](https://render.com), choose **New**, then **Blueprint**, and pick this repo. It reads `render.yaml`.
2. Fill in the secret settings it asks for (Gemini key, Twilio details, voice ID).
3. Point your Twilio number and TwiML App at `https://<your-app>.onrender.com/voice`, and the number's messaging webhook at `https://<your-app>.onrender.com/sms`.
4. Free Render services sleep after 15 minutes without traffic, which would make the first call slow. Add a free monitor at [UptimeRobot](https://uptimerobot.com) that opens `https://<your-app>.onrender.com/health` every 5 minutes to keep it awake.

Caller memory, texted price updates and reservations live in files, and free Render services lose files when they restart or redeploy, so they reset then.

To keep pharmacy phone numbers out of git, add `pharmacy-phones.json` under **Environment > Secret Files** in Render. MedLine reads it from `/etc/secrets/`.

## License

MIT
