import { runPersonaScenarios } from '../server/persona-flow.js';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:3000');
const synthetic = process.argv.includes('--gemini');
if (synthetic && !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) {
  throw new Error('Run Gemini personas against a local adult developer demo.');
}
console.log(JSON.stringify(await runPersonaScenarios(new URL('/api/v1', base).href, { synthetic, pollMs: 300 }), null, 2));
