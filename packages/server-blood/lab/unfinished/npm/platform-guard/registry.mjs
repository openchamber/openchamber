// registry.mjs DIR PORT: @openchamber packages from DIR, everything else from npmjs through a disk cache.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const [dir, port] = process.argv.slice(2); const base = `http://127.0.0.1:${port}`;
const cache = path.join(dir, 'cache'); fs.mkdirSync(cache, { recursive: true });
const state = { latest: '2.12.1', corrupt: '', slow: 0, down: '', gone: '' }; const own = new Map();
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.tgz'))) {
  const bytes = fs.readFileSync(path.join(dir, file));
  const pkg = JSON.parse(execFileSync('tar', ['xzOf', path.join(dir, file), 'package/package.json']));
  pkg.dist = { tarball: `${base}/-/own/${file}`, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64'), shasum: createHash('sha1').update(bytes).digest('hex') };
  if (!own.has(pkg.name)) own.set(pkg.name, {}); own.get(pkg.name)[pkg.version] = pkg;
}
const json = (res, body, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
async function upstream(url, res) {
  const file = path.join(cache, createHash('sha1').update(url).digest('hex'));
  if (!fs.existsSync(file)) {
    const answer = await fetch(`https://registry.npmjs.org${url}`); if (!answer.ok) return json(res, {}, answer.status);
    let body = Buffer.from(await answer.arrayBuffer());
    if (!url.endsWith('.tgz')) body = Buffer.from(body.toString().replaceAll('https://registry.npmjs.org', base));
    fs.writeFileSync(file + '.part' + process.hrtime.bigint(), body); fs.writeFileSync(file, body);
  }
  res.writeHead(200, { 'content-type': url.endsWith('.tgz') ? 'application/octet-stream' : 'application/json' }); fs.createReadStream(file).pipe(res);
}
http.createServer(async (req, res) => {
  const url = decodeURIComponent(req.url);
  try {
    if (url.startsWith('/_set?')) { for (const [k, v] of new URLSearchParams(url.slice(6))) state[k] = v; return json(res, state); }
    if (state.down) return req.socket.destroy();
    if (url.startsWith('/v1/')) return json(res, {}, 404);
    if (req.method !== 'GET') return json(res, {}, 404);
    if (url.startsWith('/-/own/')) {
      const file = path.basename(url); console.log('GET', file); if (state.gone && (state.gone === '1' || file.includes(state.gone))) return json(res, {}, 503); if (Number(state.slow)) await new Promise(r => setTimeout(r, Number(state.slow)));
      let bytes = fs.readFileSync(path.join(dir, file)); if (state.corrupt && file.includes(state.corrupt)) { if (state.damage === 'cut') bytes = bytes.subarray(0, bytes.length >> 1); else bytes[bytes.length - 5] ^= 1; }
      res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(bytes);
    }
    const [, scope, name, version] = url.split('?')[0].split('/'); const versions = own.get(`${scope}/${name}`);
    if (!versions) return await upstream(req.url, res);
    if (version) return versions[version] ? json(res, versions[version]) : json(res, {}, 404);
    json(res, { name: `${scope}/${name}`, 'dist-tags': { latest: state.latest }, versions });
  } catch (error) { console.log(String(error)); json(res, {}, 502); }
}).listen(Number(port), '127.0.0.1', () => console.log('ready', [...own].map(([n, v]) => n + ' ' + Object.keys(v))));
