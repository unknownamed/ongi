import { runPersonaScenarios } from '../server/persona-flow.js';
import { groundingScenarios, personas } from '../server/fixtures/persona-scenarios.js';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:3000');
const synthetic = process.argv.includes('--gemini');
if (synthetic && !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) {
  throw new Error('Run Gemini personas against a local adult developer demo.');
}
const ids = process.argv.slice(3).filter(value => value !== '--gemini');
const selected = ids.length ? [...personas, ...groundingScenarios].filter(persona => ids.includes(persona.id)) : personas;
if (ids.some(id => !selected.some(persona => persona.id === id))) throw new Error('Unknown persona ID');
console.log(JSON.stringify(await runPersonaScenarios(new URL('/api/v1', base).href, { synthetic, pollMs: 300 }, selected), null, 2));
