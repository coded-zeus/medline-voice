// Talk to the agent by typing, without a phone call. Costs no Twilio credit.
// Remembers you between runs like a returning caller. Start fresh with: npm run chat -- --new
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { Agent, PIDGIN } from '../src/agent.js';
import { config } from '../src/config.js';
import { recall, remember, memoryNote, greetingFor } from '../src/memory.js';

if (!config.geminiApiKey) {
  console.error('Set GEMINI_API_KEY in .env first.');
  process.exit(1);
}

const callerId = process.argv.includes('--new') ? `text:${Date.now()}` : 'text:local';
const memory = recall(callerId);
const context = {
  callerNumber: null, smsSent: 0, endRequested: false, simulateSms: true,
  searches: [], area: null, pidgin: false,
};
const agent = new Agent(context, memoryNote(memory));
const rl = createInterface({ input: stdin, output: stdout });

function hangUp() {
  remember(callerId, { area: context.area, searches: [...context.searches].reverse(), pidgin: context.pidgin });
  console.log('\n[call ended]');
  rl.close();
  process.exit(0);
}
rl.on('SIGINT', hangUp);

console.log(`MedLine text mode (model: ${config.geminiModel}). Ctrl+C to hang up.\n`);
console.log(`medline> ${greetingFor(memory, config.welcomeGreeting)}`);

while (!context.endRequested) {
  const text = (await rl.question('you> ')).trim();
  if (!text) continue;
  if (PIDGIN.test(text)) context.pidgin = true;
  // Print the prefix only when the reply starts, so tool and SMS logs stay on their own lines.
  let started = false;
  const out = (s) => {
    if (!started) stdout.write('medline> ');
    started = true;
    stdout.write(s);
  };
  try {
    for await (const token of agent.respond(text)) out(token);
  } catch (err) {
    out(`[error] ${err.message}`);
  }
  stdout.write('\n');
}
hangUp();
