import { Agent, PIDGIN } from './agent.js';
import { config } from './config.js';
import { recall, remember, memoryNote } from './memory.js';
import { spokenUpdate, forgetLiveCall } from './reservations.js';
import { emit, webIdFrom } from './live.js';
import { soundsLikeGoodbye } from './tools.js';

// Browser callers have no phone number, but see captions and an on-screen pharmacy phone.
const BROWSER_NOTE = `

This is a browser call from the MedLine web page. The caller has no phone number, so never offer to text them. Read the street and landmark out if they want directions. When you reserve, the request appears on a pharmacy phone shown on their screen. Tell them, briefly, to tap YES or NO there to answer as the pharmacy, and that you'll stay on the line.`;

// Extra guidance for callers outside Nigeria, who are most likely trying the demo.
const ABROAD_NOTE = `

This caller is outside Nigeria, most likely someone trying the MedLine demo, such as a hackathon judge.
- Use clear, standard English. No Pidgin words at all, not even "no wahala", unless they speak Pidgin first.
- If they do not know a Lagos area, search around Allen Avenue in Ikeja straight away and say that is where you looked. Don't ask first.
- They may not know Nigerian medicine brands. Brand or generic names both work, like "amoxicillin" or "insulin".`;

const FALLBACK = 'Sorry, I had a small problem on my side. Please say that again.';

// One live call over the Conversation Relay WebSocket.
export class CallSession {
  constructor(send) {
    this.send = send;
    this.context = { callerNumber: null, smsSent: 0, endRequested: false, searches: [], area: null, pidgin: false };
    this.agent = new Agent(this.context);
    this.current = null;
    this.callerId = null;
    this.closed = false;
    this.waitingAnnouncements = [];
    // The pharmacy answered a reservation while the caller is still on the line.
    this.context.onReservationUpdate = (r) => this.announce(spokenUpdate(r, this.context.pidgin));
  }

  // Say something the caller did not ask for, without talking over MedLine's own reply.
  announce(text) {
    if (this.closed) return;
    if (this.current && !this.current.signal.aborted) return this.waitingAnnouncements.push(text);
    this.send({ type: 'text', token: text, last: true });
    this.agent.addSpoken(text);
    console.log(`[medline] ${text}`);
    this.context.emit?.({ type: 'medline', text });
  }

  handle(msg) {
    switch (msg.type) {
      case 'setup':
        this.callSid = msg.callSid;
        this.region = msg.customParameters?.region ?? 'abroad';
        // Browser callers see captions and results live on the page.
        this.context.webId = webIdFrom(msg.from);
        this.context.emit = (event) => emit(this.context.webId, event);
        // Browser callers show up as "client:web-...", which cannot receive SMS.
        this.context.callerNumber = /^\+\d{8,15}$/.test(msg.from ?? '') ? msg.from : null;
        console.log(`[call ${msg.callSid}] from ${msg.from}`);
        // Phone number, or "client:web-<id>" for browser callers who have called before.
        this.callerId = msg.from ?? null;
        this.agent = new Agent(this.context, memoryNote(recall(this.callerId)) +
          (this.region === 'abroad' ? ABROAD_NOTE : '') + (this.context.webId ? BROWSER_NOTE : ''));
        this.context.emit({ type: 'call-started', region: this.region });
        if (msg.customParameters?.greeting) this.context.emit({ type: 'medline', text: msg.customParameters.greeting });
        this.limitTimer = setTimeout(() => this.timeUp(), config.maxCallSeconds * 1000);
        break;
      case 'prompt':
        if (msg.last === false) return;
        console.log(`[caller] ${msg.voicePrompt}`);
        this.context.emit?.({ type: 'caller', text: msg.voicePrompt });
        if (PIDGIN.test(msg.voicePrompt)) this.context.pidgin = true;
        this.reply(msg.voicePrompt);
        break;
      case 'interrupt':
        this.current?.abort();
        this.agent.markInterrupted(msg.utteranceUntilInterrupt);
        break;
      case 'dtmf':
        break;
      case 'error':
        console.error(`[twilio error] ${msg.description}`);
        break;
      default:
        console.log(`[unhandled message] ${msg.type}`);
    }
  }

  async reply(text) {
    this.current?.abort();
    const controller = new AbortController();
    this.current = controller;
    const { signal } = controller;

    let spoken = '';
    const started = Date.now();
    let firstWordsMs = null;
    try {
      for await (const token of this.agent.respond(text, { signal })) {
        if (signal.aborted) return;
        firstWordsMs ??= Date.now() - started;
        spoken += token;
        this.send({ type: 'text', token, last: false });
      }
    } catch (err) {
      if (signal.aborted) return;
      console.error('[agent error]', err.message);
      spoken += FALLBACK;
      this.send({ type: 'text', token: FALLBACK, last: false });
    }
    if (signal.aborted) return;

    this.send({ type: 'text', token: '', last: true });
    console.log(`[medline] ${spoken}`);
    console.log(`[timing] first words after ${firstWordsMs ?? Date.now() - started} ms`);
    this.context.emit?.({ type: 'medline', text: spoken, firstWordsMs });
    if (this.current === controller) this.current = null;
    for (const text of this.waitingAnnouncements.splice(0)) this.announce(text);

    // Safety net: the model said goodbye to a goodbye but forgot to hang up.
    if (!this.context.endRequested && soundsLikeGoodbye(text) && /\b(goodbye|bye)\b/i.test(spoken)) {
      this.context.endRequested = true;
    }
    if (this.context.endRequested) {
      // Give the goodbye time to play before hanging up.
      const delay = Math.min(8000, 1500 + spoken.length * 60);
      setTimeout(() => this.send({ type: 'end' }), delay);
    }
  }

  // Hard cap on call length so a forgotten or abusive call cannot drain credit.
  timeUp() {
    this.current?.abort();
    this.send({ type: 'text', token: 'Sorry, this demo call has reached its time limit. Goodbye.', last: true });
    setTimeout(() => this.send({ type: 'end' }), 4000);
  }

  close() {
    this.closed = true;
    this.context.emit?.({ type: 'call-ended' });
    forgetLiveCall(this.context.onReservationUpdate);
    this.current?.abort();
    clearTimeout(this.limitTimer);
    try {
      remember(this.callerId, {
        area: this.context.area,
        searches: [...this.context.searches].reverse(),
        pidgin: this.context.pidgin,
      });
    } catch (err) {
      console.error('[memory] could not save:', err.message);
    }
  }
}
