import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/session-assist');
const { buildAssistPrompt, buildAssistSystemPrompt } = await import(pathToFileURL(resolve(root, 'prompt.js')));
const digest = createHash('sha256');
for (const recap of [true, false]) {
  for (const suggestion of [true, false]) {
    const targets = { recap, suggestion };
    const turns = [1, 2, 3].map(index => ({
      user: { text: `${index} ${'a'.repeat(2000)}`, authored: `Перевір ${index}` },
      assistant: { text: `Answer ${index} ${'b'.repeat(3000)}` },
      complete: index !== 2,
      activity: [{ kind: 'command', label: 'bun test', outcome: 'ok' }],
    }));
    digest.update(buildAssistSystemPrompt(targets));
    assert.equal(buildAssistPrompt(turns, targets, 999), null);
    for (const budget of [1000, 7000, 15000, Infinity]) {
      const prompt = buildAssistPrompt(turns, targets, budget);
      assert.equal(prompt.language, 'Перевір 1\nПеревір 2\nПеревір 3');
      assert(prompt.text.length <= budget);
      assert(prompt.text.includes('Answer 3'));
      digest.update(JSON.stringify(prompt));
    }
  }
}
console.log(digest.digest('hex'));
