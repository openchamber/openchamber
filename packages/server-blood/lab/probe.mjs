// Ask one running stand every HTTP route of a table and record what it answers.
//   node probe.mjs <stand.json> <out.jsonl> [group number or path substring] [table.tsv]
// It sends made-up ids, so a 404 can also mean "no such id". Compare with the old backend before calling a route missing.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [stateFile, out, only = '', table = fileURLToPath(new URL('./routes/old-server.tsv', import.meta.url))] = process.argv.slice(2);
const stand = JSON.parse(readFileSync(stateFile, 'utf8'));
const [head, ...lines] = readFileSync(table, 'utf8').trim().split('\n').map((line) => line.split('\t'));
const column = (name) => head.indexOf(name);
const headers = {
  origin: stand.url, 'sec-fetch-site': 'same-origin', cookie: stand.cookie,
  'x-opencode-directory': encodeURIComponent(stand.project),
};
// These stop the server, end the session or reach the network.
const skip = /logout|auth\/reset|shutdown|update-install|opencode\/upgrade|config\/reload|auth\/session$/;
const call = async (method, path, body) => {
  const signal = AbortSignal.timeout(8000);
  // The clients send no body with these two.
  const bare = method === 'GET' || method === 'DELETE';
  try {
    const answer = await fetch(stand.url + path, {
      method, signal, redirect: 'manual', body: bare ? undefined : body,
      headers: { ...headers, ...(bare ? {} : { 'content-type': 'application/json' }) },
    });
    const type = (answer.headers.get('content-type') ?? '').split(';')[0];
    if (type === 'text/event-stream') { await answer.body.cancel(); return { status: answer.status, type, body: 'stream' }; }
    return { status: answer.status, type, body: (await answer.text()).slice(0, 4000) };
  } catch (error) {
    return { status: 0, type: '', body: String(error.cause?.code ?? error.name) };
  }
};
const made = await call('POST', '/api/session', JSON.stringify({ location: { directory: stand.project } }));
const session = made.body.match(/ses_\w+/)?.[0] ?? 'ses_00000000000000000000000000';
const fill = (path) => path.replace(/ \(.*$/, '')
  .replace(/(\/sessions?)\/\{\}/, `$1/${session}`)
  .replace(/(\/message|\/inbox)\/\{\}/, '$1/msg_00000000000000000000000001')
  .replace(/\/permission\/\{\}/, '/permission/per_00000000000000000000000001')
  .replace(/\/form\/\{\}/, '/form/frm_00000000000000000000000001')
  .replace(/(projects|project-context)\/\{\}/, `$1/${stand.projectId}`)
  .replace(/source-control\/\{\}/, 'source-control/github')
  .replace(/(provider|integration)\/\{\}/, '$1/openai')
  .replaceAll('{}', 'abc123');
const query = (path) => (/^\/api\/(git|fs|source-control|config|environment|project)\b/.test(path) && !path.includes('?')
  ? `?directory=${encodeURIComponent(stand.project)}` : '');
const rows = [['GET', '/api/zz-route-that-does-not-exist'], ['GET', '/health']];
for (const line of lines) {
  const method = line[column('method')], path = line[column('path')];
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || skip.test(path)) continue;
  if (only && !path.includes(only) && !(line[column('group')] ?? '').startsWith(`${only} `)) continue;
  rows.push([method, path]);
}
// Reads first, so that a write cannot change what a read sees.
rows.sort((a, b) => Number(a[0] !== 'GET') - Number(b[0] !== 'GET'));
const result = [];
for (const [method, path] of rows) {
  const filled = fill(path);
  result.push({ method, path, ...await call(method, filled + query(filled), '{}') });
}
const mask = (text) => [[stand.project, '<project>'], [stand.data, '<data>'], [stand.projectId, '<projectId>'], [stand.url, '<url>'], [session, '<session>']]
  .reduce((value, [from, to]) => value.replaceAll(from, to), text);
writeFileSync(out, result.map((row) => JSON.stringify({ ...row, body: mask(row.body) })).join('\n') + '\n');
const counts = {};
for (const row of result) counts[row.status] = (counts[row.status] ?? 0) + 1;
console.log(result.length, 'routes', counts);
