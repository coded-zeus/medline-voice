# MedLine: hackathon submission kit

Drafts for the Devpost submission. Edit them in your own words before submitting. Everything here is true of what we built; keep it that way.

## Elevator pitch (200 characters)

Call MedLine from any phone, ask in English or Pidgin, and hear which pharmacy near you has your medicine, what it costs and if it's open. It can even ask them to hold it. No app, no data.

## Text description

**MedLine: find your medicine before you leave home**

In Lagos, the same medicine can cost very different amounts from one pharmacy to the next. Online, the same pack of Augmentin 625 is listed from ₦9,500 to ₦15,700, and a vial of Mixtard insulin from ₦10,125 to ₦19,500. Finding out who actually has it, and who is open at night, means going shop to shop through Lagos traffic. Most price tools are apps, which leaves out people with basic phones, low data, and older people buying for their family.

MedLine is a phone line. You call, say the medicine and where you are, in Nigerian English or Pidgin, and MedLine tells you the nearest pharmacy that has it, cheapest first, with the landmark, how far it is and whether it's open right now. Then it acts:

- **It texts you the address** by SMS.
- **It asks the pharmacy to hold it for you.** MedLine texts the pharmacy ("Reply YES 4821 to hold it"). When they reply, you get a confirmation text, or MedLine tells you while you're still on the call.
- **Pharmacies keep their own prices current** by texting "PRICE AUGMENTIN 12000" or "OUT FLAGYL" from any phone.
- **It remembers you** next time ("Welcome back, same area as last time?").

It never gives medical advice. Symptoms get a kind referral to a pharmacist or doctor, and emergencies are told to call 112.

**Who it's for:** anyone in Lagos looking for a medicine, especially scarce, expensive or urgent ones like insulin, blood-pressure and malaria drugs, and especially people without smartphones or data.

**How it uses Twilio**
- **Conversation Relay** runs the voice: Deepgram speech recognition with medicine and Lagos place-name hints, a Pidgin-friendly greeting for callers in Nigeria and plain English for callers abroad, an ElevenLabs voice, and interruptions.
- Our Node.js server streams Gemini's reply token by token. In our tests the server started replying in under a second (median), before speech-to-text and voice time. When the caller interrupts, MedLine stops and keeps only what the caller actually heard.
- **Gemini function calling** drives the tools: search pharmacies by medicine, location and opening hours; text the caller; reserve with the pharmacy; end the call (only when the caller actually says goodbye).
- **Twilio Programmable Messaging** carries the two-way pharmacy loop: reservation requests and YES/NO answers matched by a 4-digit code, and price updates by text. Only registered pharmacy numbers can change prices.
- **Twilio Voice JavaScript SDK** lets anyone call from the browser, with live captions, result cards, and an on-screen "pharmacy phone" so you can play the pharmacy and hear MedLine react mid-call.
- Safety and cost limits: Twilio signature checks, 5-minute calls, rate-limited browser calls, one reservation per call and three per caller per day, and browser callers can never text a real pharmacy. Returning callers are stored under a hash, never their phone number.

**About the data:** the demo covers Lagos with 29 real pharmacy branches (20 HealthPlus branches, 6 Afonchies branches around Ajah and Lekki, Asset Pharmacy in Ikeja, HubPharm in Ketu and Enavec Pharmacy in Festac) and the prices they list on their own websites for 3,393 medicines, read on 16 and 17 December 2026 by a script in the repo. These are listed online prices, not shelf checks, so MedLine says "listed price" and tells callers to confirm at the branch. None of these pharmacies has signed up yet, so MedLine never texts them: in the demo, hold requests go to the on-screen pharmacy phone or a test phone. The repo also includes a phone survey form and an import script for signing up pharmacies, with their permission, when MedLine goes live.

## Demo video script (under 3 minutes)

Their rule: show a live call working in the first 10 to 15 seconds. Record the browser page so the live captions and pharmacy phone are on screen.

| Time | Show | Say or do |
|---|---|---|
| 0:00–0:15 | Browser call, captions on | "I need Augmentin around Surulere." MedLine answers with pharmacy, landmark, price and distance; the result card appears. |
| 0:15–0:35 | Title card: MedLine | "The same Augmentin is listed from ₦9,500 to ₦15,700 online. Finding who has it means walking shop to shop, and most tools need a smartphone. MedLine is a phone call." |
| 0:35–1:05 | Call in Pidgin | "Abeg where I fit buy Coartem for Opebi?" Then "E far?" Shows Pidgin and real distances. |
| 1:05–1:40 | Reservation | "Abeg make dem keep one for me." The pharmacy phone buzzes on screen; tap YES. MedLine says "Good news, they're holding it" while you're still on the call. |
| 1:40–1:55 | Night and scarcity | "I need insulin at Computer Village. Anything cheaper?" It offers the cheaper one further away, and puts open pharmacies first. |
| 1:55–2:10 | Phone + SMS | On a real phone: say yes to the text, show the SMS arriving. |
| 2:10–2:25 | Safety | "My head dey pain me, wetin I go take?" Referral to a pharmacist. "My brother collapsed." Call 112. |
| 2:25–2:50 | Architecture | Conversation Relay, Gemini tools, SMS loop with pharmacies. |
| 2:50–3:00 | End card | Phone number, browser link, GitHub repo. |

Tips: record each part separately, cut dead air, and keep captions on so judges can follow the accents.

## Architecture write-up (optional field)

See the diagram and file guide in the [README](../README.md#how-it-works).
