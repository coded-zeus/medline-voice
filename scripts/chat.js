// Talk to the agent by typing, without a phone call. Costs no Twilio credit.
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { Agent } from '../src/agent.js';
import { config } from '../src/config.js';

if (!config.geminiApiKey) {
  console.error('Set GEMINI_API_KEY in .env first.');
  process.exit(1);
}

const context = { callerNumber: null, smsSent: 0, endRequested: false, simulateSms: true };
const agent = new Agent(context);
const rl = createInterface({ input: stdin, output: stdout });

console.log(`MedLine text mode (model: ${config.geminiModel}). Ctrl+C to quit.\n`);
console.log(`medline> ${config.welcomeGreeting}`);

while (!context.endRequested) {
  const text = (await rl.question('you> ')).trim();
  if (!text) continue;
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
console.log('[call ended]');
rl.close();
