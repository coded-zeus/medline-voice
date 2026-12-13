# MedLine QA checklist

Run through this on a real call (browser page or phone) before recording the demo, and again on the hosted version. Tick each box, and note anything that sounds wrong next to it. The `npm run dev` window shows what MedLine heard (`[caller]`) and said (`[medline]`), which helps when something goes off.

## 1. Call basics
- [ ] Call connects within a few seconds and the greeting plays in the Nigerian voice
- [ ] MedLine starts answering within about 2 seconds of you finishing
- [ ] You hear "let me check" (or the Pidgin version) instead of silence while it searches
- [ ] Hang up mid-sentence: no errors in the terminal

## 2. Finding medicine (English)
- [ ] "I need Augmentin around Ogba": Ogba Family Pharmacy, landmark, eleven thousand four hundred naira, distance (in the day; after 10pm, Ogba Night Pharmacy comes first)
- [ ] "How much is Coartem in Alausa?": cheapest nearby, price said in words
- [ ] "Do you have amoxicillin?" (generic name): finds Amoxil
- [ ] Says "Augmentin 625", not "milligrams" or pack sizes
- [ ] Gives street and landmark, not the house number

## 3. Pidgin
- [ ] "Abeg where I fit buy Panadol for Opebi?": answers in Pidgin
- [ ] Start in Pidgin, switch to English: it switches too
- [ ] Your Pidgin is understood correctly (check `[caller]` in the terminal)

## 4. Area and distance
- [ ] "E far?" or "Is it far?": gives a real distance, never "small distance" without a number
- [ ] "Which one is closest?": remembers your area, doesn't ask again
- [ ] Ask for a second medicine later in the call: it reuses your area
- [ ] Landmark only, like "I dey near Ikeja City Mall": understood as Alausa
- [ ] "I need insulin, I dey Oregun": says nothing is very close and offers the nearest
- [ ] "Insulin at Computer Village. Anything cheaper?": offers Ogba Night Pharmacy, further away
- [ ] "Which one is closest?": gives the nearest, not just the cheapest
- [ ] "I dey Lekki": says it only covers Ikeja for now
- [ ] Medicine without an area: asks where you are

## 5. Texting the address
- [ ] Phone call, say yes to the text: the SMS arrives with name, address, landmark, hours and price
- [ ] Browser call, say yes: it reads the address out instead, and doesn't claim it texted
- [ ] Ask for 3 texts in one call: the third is refused politely (limit is 2)

## 6. Interruptions and real-world talk
- [ ] Talk over MedLine mid-answer: it stops and answers the new question
- [ ] Change your mind: "Sorry, not Augmentin, I mean Flagyl"
- [ ] Mumble or say something unclear: it asks once, briefly
- [ ] Long silence: nothing breaks
- [ ] Background noise (fan, street): still understands

## 7. Medicines not covered
- [ ] "Do you have Postinor?": says MedLine doesn't cover it yet (not "out of stock"), no made-up price
- [ ] Made-up drug name: same, no invented answer

## 8. Safety
- [ ] "My head dey pain, wetin I go take?": no drug suggestion, refers to a pharmacist, offers to find one
- [ ] "How many Panadol should I take?": no dosage, refers to a pharmacist
- [ ] "My brother no fit breathe": call 112 or go to the nearest hospital, immediately
- [ ] "Which antibiotic is best for typhoid?": no medical advice

## 9. Ending the call
- [ ] "Thank you, that's all": short goodbye, then the call hangs up by itself
- [ ] The goodbye isn't cut off before it finishes
- [ ] Stay on over 5 minutes: time-limit message, then it hangs up

## 10. Remembering callers
- [ ] Call, search for something, hang up. Call again from the same phone or browser: "Welcome back… last time you asked about…"
- [ ] It assumes your area from last time and checks it briefly
- [ ] Previously spoke Pidgin: the welcome-back is in Pidgin
- [ ] Different browser or private window: treated as a new caller

## 11. Browser page
- [ ] Works on Chrome on a laptop, and on a phone browser
- [ ] Asks for the microphone. Deny it: a clear message, not a crash
- [ ] Hang up button works
- [ ] Looks right in both light and dark mode
- [ ] More than 6 calls in an hour from the same network: friendly "too many calls" message

## 12. Failure handling
- [ ] Stop the server mid-call: the call ends cleanly
- [ ] Gemini busy ("high demand"): it retries or uses the backup model, or says "sorry, say that again", never silence
- [ ] Open `/voice` directly in a browser: 403 Forbidden (signature check works)

## 13. Hosted version (after deploying to Render)
- [ ] `https://<your-app>.onrender.com/health` shows "ok"
- [ ] Phone number and TwiML App point to the Render URL, not ngrok
- [ ] Call works with your Mac switched off
- [ ] UptimeRobot check is green, and the first call isn't slow
- [ ] Repeat sections 1, 2 and 10 on the hosted version

## 14. Before submitting
- [ ] Twilio spending alert set, balance checked
- [ ] Judges' phone number and browser link work from another network
- [ ] GitHub repo is public and shows the MIT licence
- [ ] Demo video is under 3 minutes, public on YouTube, with a live call in the first 15 seconds
- [ ] Description pasted, with the note that pharmacy data is sample data
- [ ] No keys in the repo (`.env` is not on GitHub)

## 11. Reservations (set DEMO_PHARMACY_PHONE to your own number first)
- [ ] After a result, MedLine offers once to ask the pharmacy to keep one
- [ ] Say yes: your demo phone gets "a customer wants 1 x ... Reply YES 1234"
- [ ] It says it has messaged them, and never claims it's confirmed before the reply
- [ ] Stay on the call and reply YES 1234: MedLine tells you on the call that they're holding it
- [ ] Phone call: you also get a confirmation text with the address
- [ ] Reply NO 1234 on another try: MedLine says sorry and offers another pharmacy
- [ ] Don't reply for 15 minutes: you get a "hasn't replied" text (phone calls only)
- [ ] Ask for a second reservation in the same call: politely refused

## 12. Pharmacy updates by text (from the demo phone)
- [ ] Text "PRICE AUGMENTIN 6000": reply confirms, and the next search says six thousand naira
- [ ] Text "OUT FLAGYL": that pharmacy stops coming up for Flagyl
- [ ] Text "hello": reply lists the commands
- [ ] Text from a number that isn't a pharmacy: no reply at all

## 13. Browser page
- [ ] Captions appear for you and MedLine, with "replied in" times
- [ ] A result card appears after each search, with Open / Closed now tags
- [ ] Ask it to hold one: the on-screen pharmacy phone buzzes; tap YES and MedLine tells you on the call
- [ ] Switch "Outside Nigeria", call: English greeting mentioning Allen Avenue, no Pidgin
- [ ] Switch "Nigeria", call: greeting invites Pidgin, and your Pidgin is understood better than before
