import { Agent, PIDGIN } from './agent.js';
import { config } from './config.js';
import { recall, remember, memoryNote } from './memory.js';

const FALLBACK = 'Sorry, I had a small problem on my side. Please say that again.';

// One live call over the Conversation Relay WebSocket.
export class CallSession {
  constructor(send) {
    this.send = send;
    this.context = { callerNumber: null, smsSent: 0, endRequested: false, searches: [], area: null, pidgin: false };
    this.agent = new Agent(this.context);
    this.current = null;
    this.callerId = null;
  }

  handle(msg) {
    switch (msg.type) {
      case 'setup':
        this.callSid = msg.callSid;
        // Browser callers show up as "client:web-...", which cannot receive SMS.
        this.context.callerNumber = /^\+\d{8,15}$/.test(msg.from ?? '') ? msg.from : null;
        console.log(`[call ${msg.callSid}] from ${msg.from}`);
        // Phone number, or "client:web-<id>" for browser callers who have called before.
        this.callerId = msg.from ?? null;
        this.agent = new Agent(this.context, memoryNote(recall(this.callerId)));
        this.limitTimer = setTimeout(() => this.timeUp(), config.maxCallSeconds * 1000);
        break;
      case 'prompt':
        if (msg.last === false) return;
        console.log(`[caller] ${msg.voicePrompt}`);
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
    try {
      for await (const token of this.agent.respond(text, { signal })) {
        if (signal.aborted) return;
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
