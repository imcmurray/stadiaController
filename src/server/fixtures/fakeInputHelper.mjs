// 🧪 Fake input helper speaking the same JSON-lines protocol as helper/src/main.rs, for tests.
import { createInterface } from 'node:readline';

const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  const request = JSON.parse(line);
  const reply = (body) => process.stdout.write(`${JSON.stringify({ id: request.id, ...body })}\n`);
  switch (request.op) {
    case 'hello':
      reply({ ok: true, result: { version: 1, name: 'fake' } });
      break;
    case 'keyboard.tap':
      if (request.codes.length === 0) {
        reply({ ok: false, error: 'keyboard.tap needs at least one key code' });
      } else {
        setTimeout(() => reply({ ok: true, result: { tapped: request.codes.length } }), request.codes.length === 2 ? 30 : 0);
      }
      break;
    case 'exit':
      process.exit(3);
      break;
    case 'ignore':
      break;
    default:
      reply({ ok: false, error: `Unknown op ${request.op}` });
  }
});
