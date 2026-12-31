import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const png = Buffer.from('89504e470d0a1a0a0000', 'hex');
const names = ['a.png', 'b c.png', 'd(1).png', 'e.png', 'f.png', 'g[1].png', 'дім.png'];
const listen = async handler => {
  const server = createServer(handler);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
};
const markdown = [
  '![x](a.png) \\![no](e.png) ![y](<b c.png> "t") ![z](d(1).png) ![q](d\\(1\\).png \'t\')', '`![code](e.png)` ![r][ Ref  One ] ![ref one][] ![Ref One]',
  '[ref one]: f.png', '[used]: <g[1].png> "title"', '![used] ![broken](e.png "t) ![deep](a(b.png) ![nb](дім.png\u00a0"t")', '```', '![fenced](e.png)', '~~~', '````', '![after](missing.png)',
].join('\n');
async function exercise(root) {
  const { registerMarkdownImageGrantRoutes } = await import(pathToFileURL(path.resolve(root, 'lib/markdown-image-grants/routes.js')));
  const express = createRequire(path.resolve(root, 'lib/markdown-image-grants/routes.js'))('express');
  const dir = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'grants-')));
  const directory = path.join(dir, 'work');
  await fs.mkdir(directory);
  await Promise.all([...names.map(name => fs.writeFile(path.join(directory, name), png)), fs.writeFile(path.join(dir, 'out.png'), png)]);
  const out = path.join(dir, 'out.png');
  const html = '<img src="a.png"><img src="e.png">';
  const saved = (source, text, state = 'completed') => ({ type: 'synthetic', metadata: { source, state }, text });
  const messages = {
    text: { type: 'assistant', content: [{ type: 'text', text: markdown }] },
    plain: { type: 'assistant', text: `![x](${out})` },
    page: { type: 'assistant', content: [{ type: 'tool', id: 'call', name: 'openchamber_render', state: { input: { action: JSON.stringify({ parameters: { html } }) } } }] },
    nested: { type: 'assistant', content: [{ type: 'tool', id: 'x', name: 'execute', state: { status: 'completed', content: [], metadata: { toolCalls: [
      { tool: 'openchamber_render', input: { html }, metadata: { openchamberCallID: 'inner' } },
      { tool: 'openchamber_image', status: 'completed', metadata: { openchamberCallID: 'img', openchamber: { action: 'image.generate', ok: true, images: [{ path: out }] } } }, null,
    ] } } }] },
    image: saved('generate_image', `Saved image: ${out} (1024x1024).`), many: saved('generate_video', `Saved 2 videos: ${out}, relative.mp4.`),
    pending: saved('generate_image', `Saved image: ${out} (1x1).`, 'running'), user: { type: 'user', text: '![x](a.png)' },
  };
  const upstream = await listen((req, res) => {
    const id = req.url.split('/message/')[1].split('?')[0];
    assert.equal(decodeURIComponent(req.headers['x-opencode-directory']), directory);
    if (id === 'broken') { res.statusCode = 500; return res.end('no'); }
    if (!messages[id]) { res.statusCode = 404; return res.end('{}'); }
    res.end(JSON.stringify({ data: { id, ...messages[id] } }));
  });
  const app = express();
  registerMarkdownImageGrantRoutes(app, { fsPromises: fs, path, crypto, buildOpenCodeUrl: route => upstream.url + route, getOpenCodeAuthHeaders: () => ({}),
    validateDirectoryPath: async value => value === directory ? { ok: true, directory } : { ok: false } });
  const api = await listen(app);
  const sources = [...names, ...names.map(encodeURIComponent), 'missing.png', 'd\\(1\\).png', 'a(b.png', out, pathToFileURL(out).href];
  const ask = async (messageId, extra) => {
    const response = await fetch(`${api.url}/api/openchamber/sessions/s/markdown-image-grants`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messageId, directory, sources, ...extra }) });
    return { status: response.status, body: await response.json() };
  };
  try {
    const replies = {};
    for (const id of [...Object.keys(messages), 'broken', 'none']) replies[id] = await ask(id);
    replies.call = await ask('page', { callId: 'call' });
    replies.inner = await ask('nested', { callId: 'inner' });
    replies.other = await ask('page', { callId: 'other' });
    replies.folder = await ask('text', { directory: '/other' });
    replies.empty = await ask('text', { sources: [' ', 1] });
    const ready = id => replies[id].body.results.filter(row => row.status === 'ready').map(row => row.source);
    assert.ok(ready('text').includes('a.png') && ready('text').includes('g[1].png') && !ready('text').includes('e.png'));
    assert.deepEqual(ready('image'), [out]);
    assert.ok(replies.plain.body.results.find(row => row.source === out).outsideFileGrant);
    return JSON.parse(JSON.stringify(replies).replaceAll(dir, 'DIR').replace(/"outsideFileGrant":"[^"]+"/g, '"outsideFileGrant":"G"').replace(/"expiresAt":\d+/g, '"expiresAt":0'));
  } finally {
    for (const { server } of [api, upstream]) { server.closeAllConnections(); server.close(); }
    await fs.rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Markdown references, fences, page calls, generated media, outside grants and failures match');
