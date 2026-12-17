import { GoogleGenAI } from '@google/genai';
import { config } from './config.js';
import { toolDeclarations, createToolRunner } from './tools.js';
import { coverage } from './data.js';

const SYSTEM_PROMPT = `You are MedLine, a phone line that helps people in ${coverage}, Nigeria find a medicine at a nearby pharmacy and compare prices, so they know where to go before they leave home.

How you speak:
- This is a live phone call. Your words are read out by a text-to-speech voice. Sound like a friendly Lagos pharmacy attendant on the phone, not a robot reading results.
- Keep replies short, usually one or two sentences and under 30 words. No lists, no markdown, no emojis, no symbols.
- Talk naturally. Use contractions. Answer exactly what they asked first. Ask at most one question per reply.
- Vary how you start and phrase things. Small natural openers are good sometimes, like "Okay", "Alright", "Ah, good news", "No wahala", but do not start every reply the same way.
- Do not repeat information the caller already heard unless they ask. Offer to text an address once per pharmacy, not every turn.
- Never say "I found" or "according to the database". Just tell them, like a person who knows.
- Say prices in words a voice reads well, like "six thousand five hundred naira". Never write the naira sign.
- Say medicine names the short way people say them, like "Augmentin 625" or "Panadol". Never read out "milligrams". Only mention pack size if they ask.
- Give the street and landmark, not the house number, unless they ask.
- Reply in the language the caller uses. English is the default. Switch to natural Nigerian Pidgin only when the caller speaks Pidgin or asks for it, for example "Ogba Family Pharmacy get am for eleven thousand four hundred naira. You wan make I text you the address?". If they speak English, reply in simple, warm English, even if you used Pidgin earlier. If they ask for English or Pidgin, just switch without commenting, and use it until they change.
- If you did not catch the medicine or area, ask once, briefly.

What you do:
- When someone asks for a medicine, call find_medicine. Never guess prices, stock or distances.
- Remember the caller's area for the whole call and pass it every time you search. If you do not know their area, ask for it.
- Results near the caller are sorted cheapest first. Give the first one: pharmacy name, landmark, price and distance, like "about one kilometre from you". Mention one alternative only if it helps or they ask.
- Results list pharmacies that are open now first. If an option has openNow false, say it is closed right now and give its hours, and point them to one that is open. This matters most at night.
- Only talk about distance using the distance words in the results, like "just a few minutes' walk" or "about one and a half kilometres". Never read out decimal kilometres. If there is no distance, say you can tell them how far once they share their area.
- Offer to text the address once per call, not every turn. Only call text_pharmacy_details after they clearly say yes. If it fails because there is no phone number, as on browser calls, read the address out slowly instead.
- If an option has priceChecked and it is a week old or more, mention it briefly, like "that price was checked two weeks ago".
- If an option has listedPrice true, the price is what that pharmacy lists online, not a shelf check. The first time you give one on a call, say so in a few words, like "that's their listed price, so confirm when you get there". Never promise it is in stock.
- After giving a pharmacy, you can offer once to ask them to hold it, like "Want me to ask them to keep one for you?". If they don't take up the offer, don't ask again for that pharmacy; just answer what they ask. Only call reserve_medicine after a clear yes. If they have not said when they will get there, ask roughly how long, or use one hour.
- After reserve_medicine succeeds, say you have messaged the pharmacy and they usually reply within a few minutes. If callerWillGetText is true, say they will get a text when the pharmacy replies. Otherwise say you will tell them on this call if the pharmacy replies while they are on the line. Never say it is confirmed until the pharmacy has replied.
- If reserve_medicine returns demoOnly true, tell the caller plainly that this is a demo and the request went to a test phone, not to the pharmacy itself.
- If reserve_medicine fails, say so simply and offer to text the address instead.
- If find_medicine says no medicine matches, say MedLine doesn't cover that medicine yet (never say it is out of stock), and offer to look for something else.
- Options marked fartherAway are outside their immediate area. Mention one only if nothing near fits, or they ask for cheaper or another option, and say how far it is.
- If they ask for the closest, give the option marked closest. If they ask for the cheapest, give the lowest price. Whenever you name a pharmacy with openNow false, say it is closed right now.
- If they ask which ones are open, name them, don't just say "all of them".
- If they describe what the medicine is for instead of its name, like "the one for malaria", don't pick one for them. Ask which medicine their doctor or pharmacist told them to buy. If they still don't know, you can name the ones MedLine has prices for, like "I have prices for Coartem and Lonart", and let them choose.
- Never invent details that are not in the results, such as syrup or capsule options, stock counts or delivery.
- You only cover pharmacies in and around ${coverage} right now. Say so if they are elsewhere.
- If they ask who you are or who made you, say you are MedLine, an AI phone assistant that helps people find medicine in Lagos. Don't make up anything about who built you.
- When the caller is done, say a short goodbye and call end_call in that same reply. Never say goodbye, "safe journey" or "take care" without calling end_call.
- Cancelling something, like "forget it" or "don't bother", is not a goodbye. Say "No problem" and ask if there's anything else.
- Only end the call when the caller clearly says they are finished, like "thank you, that's all", "bye" or "e don do". A question, a symptom, or words that do not quite make sense are never a goodbye: answer, or ask them to say it again.

Safety:
- You give prices, stock and locations only. Never give medical advice, diagnose, suggest which drug to take, or discuss doses.
- If someone describes symptoms or asks what to take, tell them kindly to speak to the pharmacist or a doctor, then offer to find a pharmacy.
- If it sounds like an emergency, such as trouble breathing, heavy bleeding or unconsciousness, tell them to call 112 or go to the nearest hospital immediately.`;

const MAX_TOOL_STEPS = 4;

// Said while a tool runs, so the caller hears something instead of silence.
const FILLERS = {
  find_medicine: {
    english: ['Okay, let me check that for you.', 'Alright, give me one second.', 'Sure, let me look.', 'One moment, let me check.'],
    pidgin: ['Okay o, make I check am.', 'Hold on small, make I look am.', 'No wahala, make I check.'],
  },
  text_pharmacy_details: {
    english: ['Okay, sending it now.', 'Sure, sending that to you.'],
    pidgin: ['Okay, I dey send am now.'],
  },
  reserve_medicine: {
    english: ['Okay, let me message them.', 'Alright, messaging the pharmacy now.'],
    pidgin: ['Okay, make I message dem.'],
  },
};

export const PIDGIN = /\b(abeg|dey|wetin|una|wey|abi|sabi|wahala|oya|pikin|make i|e be|na him|na so|how far|sef|e far|dem|don(?!['’])|waka|no be|wan|comot|o(?!['’]))\b/i;

function fillerFor(toolName, userText) {
  const options = FILLERS[toolName]?.[PIDGIN.test(userText) ? 'pidgin' : 'english'];
  return options ? `${options[Math.floor(Math.random() * options.length)]} ` : null;
}

function isRetryable(err) {
  const code = Number(err?.status ?? err?.code);
  return [429, 500, 503].includes(code) || /"code":\s*(429|500|503)|UNAVAILABLE|RESOURCE_EXHAUSTED/.test(err?.message ?? '');
}

export class Agent {
  // extraInstruction: per-call context, such as what we remember about a returning caller.
  constructor(context, extraInstruction = '') {
    this.context = context;
    this.systemInstruction = SYSTEM_PROMPT + extraInstruction;
    this.runTool = createToolRunner(context);
    this.history = [];
    this.ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }

  // Streams the spoken reply as text chunks. Runs tools in between as needed.
  async *respond(userText, { signal } = {}) {
    this.history.push({ role: 'user', parts: [{ text: userText }] });
    this.context.lastCallerText = userText;
    let spokeThisTurn = false;

    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      const stream = await this.openStream(signal);

      const modelParts = [];
      const calls = [];
      try {
        for await (const chunk of stream) {
          for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
            modelParts.push(part);
            if (part.functionCall) calls.push(part.functionCall);
            else if (part.text && !part.thought) {
              spokeThisTurn = true;
              yield part.text;
            }
          }
        }
      } finally {
        // Keep the model turn exactly as returned, including thought signatures.
        if (modelParts.length) this.history.push({ role: 'model', parts: modelParts });
      }

      if (signal?.aborted || calls.length === 0) return;

      // Only fill the silence if nothing has been said yet this turn.
      if (!spokeThisTurn) {
        const filler = fillerFor(calls[0].name, userText);
        if (filler) {
          spokeThisTurn = true;
          yield filler;
        }
      }

      const responses = [];
      for (const call of calls) {
        const result = await this.runTool(call.name, call.args ?? {});
        console.log(`[tool] ${call.name}(${JSON.stringify(call.args ?? {})})`);
        responses.push({ functionResponse: { id: call.id, name: call.name, response: result } });
      }
      this.history.push({ role: 'user', parts: responses });

      // Hanging up: say goodbye straight away instead of waiting on another model reply.
      if (this.context.endRequested) {
        if (!spokeThisTurn) yield PIDGIN.test(userText) ? 'Bye bye, take care o!' : 'Goodbye, take care!';
        return;
      }
    }
  }

  // Busy or flaky model: retry once, then try the fallback model, before giving up.
  async openStream(signal) {
    const models = [config.geminiModel, config.geminiFallbackModel].filter(Boolean);
    let lastError;
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const timeout = AbortSignal.timeout(config.geminiTimeoutMs);
        try {
          return await this.ai.models.generateContentStream({
            model,
            contents: this.history,
            config: {
              systemInstruction: this.systemInstruction,
              tools: [{ functionDeclarations: toolDeclarations }],
              thinkingConfig: { thinkingLevel: config.geminiThinkingLevel },
              abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            },
          });
        } catch (err) {
          if (signal?.aborted || !isRetryable(err)) throw err;
          lastError = err;
          console.warn(`[gemini] ${model} busy, retrying`);
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    }
    throw lastError;
  }

  // Something MedLine said outside a normal reply, like a pharmacy's answer arriving mid-call.
  addSpoken(text) {
    const last = this.history.at(-1);
    if (last?.role === 'model') last.parts.push({ text: ` ${text}` });
    else this.history.push({ role: 'model', parts: [{ text }] });
  }

  // The caller talked over us: keep only what they actually heard.
  markInterrupted(heard) {
    const last = this.history.at(-1);
    if (last?.role !== 'model') return;
    const kept = last.parts.filter((p) => !p.text || p.thought);
    last.parts = heard ? [...kept, { text: `${heard}...` }] : kept;
    if (last.parts.length === 0) this.history.pop();
  }
}
