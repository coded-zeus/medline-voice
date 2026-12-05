# MedLine: hackathon submission kit

Drafts for the Devpost submission. Edit them in your own words before submitting.

## Text description

**MedLine: find your medicine by phone, in your own words**

In Lagos, the same medicine can cost very different amounts from one pharmacy to the next, and finding out who has it in stock means walking from shop to shop. Most price-comparison tools are apps, which leaves out people with basic phones or no data.

MedLine is a phone line. You call, say the medicine you need and where you are, in Nigerian English or Pidgin, and MedLine tells you the cheapest pharmacy near you that has it, with the landmark and how far it is. It can text you the address, remembers your area the next time you call, and never gives medical advice. It points emergencies to 112.

**Who it's for:** anyone in Lagos looking for a medicine, especially people without smartphones or data, older callers, and caregivers buying for someone else.

**How it uses Twilio**
- **Conversation Relay** runs the voice side: speech-to-text tuned with medicine and place-name hints, a Nigerian-accented ElevenLabs voice, and interruption handling.
- Our Node.js server streams Gemini's reply back token by token, so MedLine starts talking quickly. When the caller interrupts, it stops and keeps only what the caller actually heard.
- **Gemini function calling** drives three tools: search pharmacies by medicine and the caller's location, send the address by **Twilio SMS**, and end the call.
- **Twilio Voice JavaScript SDK** lets anyone call from the browser.
- Requests are checked with Twilio signatures. Calls are capped at 5 minutes and browser calls are rate limited.

**What makes it different:** it is built for how Nigerians actually talk, in Pidgin and with local landmarks like "near Ogba market", and for the phones people actually have.

**Note:** the pharmacies and prices in the demo are sample data covering Ikeja, Lagos.

## Demo video script (under 3 minutes)

Their rule: show a live call working in the first 10 to 15 seconds.

| Time | Show | Say or do |
|---|---|---|
| 0:00–0:15 | Phone or browser call, captions on | Call starts. "I need Augmentin around Ogba." MedLine answers with pharmacy, landmark, price and distance. |
| 0:15–0:35 | Title card: MedLine | "Finding medicine in Lagos means walking pharmacy to pharmacy, and most tools need a smartphone. MedLine is a phone call." |
| 0:35–1:10 | Second call, in Pidgin | "Abeg where I fit buy Panadol for Opebi?" Then "E far?" and "Which one dey close pass?". Shows Pidgin, follow-up questions and real distances. |
| 1:10–1:30 | Interrupt mid-answer | Talk over MedLine. It stops and answers the new question. |
| 1:30–1:45 | "Yes, text me" | Show the SMS arriving on the phone. |
| 1:45–2:05 | Safety | "My head dey pain, wetin I go take?" It refers you to a pharmacist. "My brother no fit breathe." It says call 112. |
| 2:05–2:20 | Call again | "Welcome back! Last time you asked about Panadol." |
| 2:20–2:50 | Architecture diagram | 15 seconds on Conversation Relay, Gemini tools and SMS. |
| 2:50–3:00 | End card | Phone number, browser link, GitHub repo. |

Tips: write the script first, record each call separately, cut dead air, and add captions so judges can follow accents.

## Architecture write-up (optional field)

See the diagram and file guide in the [README](../README.md#how-it-works).
