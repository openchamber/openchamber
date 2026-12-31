import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { createContextObligatoryRuntime } = await load('context-obligatory/runtime');
  const languages = await load('walkthrough/languages');
  const tags = [undefined, '', null, {}, 'UK_ua', 'pt', 'PT_br-extra', 'zh-TW', 'enough', 'de-Latn', 'xx'];
  const locales = tags.map(tag => [languages.resolveLanguage(tag), languages.languageName(languages.normalizeLanguage(tag))]);
  assert.deepEqual(locales[4], [{ language: 'uk', fallback: false }, 'Ukrainian']);
  const requests = [], writes = [], prompts = [];
  const server = createServer(async (req, res) => {
    requests.push(req.url);
    res.setHeader('content-type', 'application/json');
    const path = req.url.split('?')[0];
    if (path.endsWith('/message')) return res.end(JSON.stringify({ cursor: null, data: [
      { type: 'compaction', status: 'pending', id: 'later' }, { type: 'compaction', status: 'completed', id: 'first' },
    ] }));
    if (path.endsWith('/lost')) { res.statusCode = 404; return res.end('{}'); }
    if (path.endsWith('/two')) return res.end(JSON.stringify({ text: ' second ' }));
    if (path.endsWith('/one')) return res.end(JSON.stringify({ content: [
      { type: 'text', text: ' first ' }, { type: 'tool', text: 'ignored' }, { type: 'text', text: 'part 2' },
    ] }));
    if (path.endsWith('/synthetic')) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      prompts.push(JSON.parse(raw));
    }
    res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const metadata = { openchamber: { context_obligatory_messages: [
    { id: 'two', role: 'assistant', createdAt: 42 }, { id: 'one', role: 'user', createdAt: 32 },
    { id: 'lost', role: 'assistant', createdAt: 36 }, { id: 'skip', role: 'system', createdAt: 0 },
  ] } };
  const runtime = createContextObligatoryRuntime({
    buildOpenCodeUrl: path => `http://127.0.0.1:${server.address().port}${path}`,
    readSessionMetadata: async () => metadata, getOpenCodeAuthHeaders: () => ({}),
    async persistContextCursor(id, directory, patch) {
      writes.push({ id, directory, patch });
      Object.assign(metadata.openchamber, patch.openchamber);
    },
  });
  try {
    const event = { type: 'session.compacted', properties: { sessionID: 'ses/a' } };
    const run = () => runtime.processPayload(event, '/space one');
    const pending = run();
    assert.equal(run(), undefined);
    await pending;
    await run();
    runtime.stop();
    assert.equal(run(), undefined);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].resume, false);
    assert.match(prompts[0].text, /first\n\npart 2\n\n---\n\n## assistant[^]+second$/);
    assert.equal(writes.length, 1);
    assert.equal(requests.some(url => url.includes('/skip')), false);
    return { writes, prompts, requests: requests.sort(), locales, names: languages.__testing.LANGUAGE_NAMES };
  } finally { server.close(); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Pinned context HTTP restoration, partial reads, duplicate cursors, shutdown and locale fallback match');
