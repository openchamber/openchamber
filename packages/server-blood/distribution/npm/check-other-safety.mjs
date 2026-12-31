import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const api = await import(pathToFileURL(resolve(root, 'lib/routing/safety-action.js')));
  const input = { command: 'pwd', path: 'file', content: 'a\nb', oldString: 'one\ntwo',
    newString: 'x'.repeat(1499) + '😀', url: 'https://example.test', nested: [null, 1, { ok: true }] };
  assert.deepEqual(api.jsonObjectSchema.parse(input), input);
  assert.equal(api.jsonObjectSchema.safeParse({ nested: [undefined] }).success, false);
  const replies = [];
  for (const name of ['shell', 'edit', 'write', 'webfetch', 'execute', 'custom']) {
    const result = api.actionFromToolCall({ name, input });
    if (name === 'custom') assert.equal(result.metadata.arguments, input);
    replies.push(result);
    const action = name === 'write' ? 'edit' : name;
    for (const metadata of [{}, { files: [{ patch: 'one' }, null, { patch: 'two' }] }, { method: 'post' },
      { input }, { extra: 'keep' }]) {
      const event = { action, resources: ['first', 'second'], metadata };
      const mapped = api.actionFromPermissionEvent(event);
      if (mapped.patterns) {
        assert.equal(mapped.patterns, event.resources);
        assert.equal(mapped.metadata, metadata);
      }
      replies.push(mapped, api.safetyActionFor(event, { name, input }));
    }
  }
  return replies;
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Recursive JSON, tool arguments, permission fallback, file diff truncation and reference identity match');
