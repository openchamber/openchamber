// node expect.mjs <out dir> <name>: holds a pair's answers against 2.12.1 from ref.<launch>.managed.<models>.json
import fs from 'node:fs'; import { join } from 'node:path';
const [dir, name] = process.argv.slice(2); let bad = 0; const read = f => { const t = fs.readFileSync(join(dir, f), 'utf8'); return JSON.parse(t.slice(t.startsWith('{') ? 0 : t.lastIndexOf('\n{\n') + 1)); };
for (const models of ['none', 'models']) for (const launch of ['api', 'token', 'cli']) {
  const ours = read(`${name}.${launch}.managed.${models}.json`), ref = read(`ref.${launch}.managed.${models}.json`), wrong = [], other = [];
  if (ours.failed) wrong.push(ours.failed);
  for (const [k, want] of Object.entries(ref)) { const got = ours[k] ?? 'nothing';
    // Signed-out answers, status, bad input, the socket and dictation are the contract. The voices themselves may differ.
    if (k === 'start') { if (!got.startsWith('login 200, OpenCode ready true')) wrong.push(`${k}: ${got}`); }
    else if (k.startsWith('python')) { if (got !== 'false') wrong.push('Python from the profile ran'); }
    else if (k === 'ws dictation') { if (!/^101 .*final "Well, I don't wish/.test(got)) wrong.push(`${k}: ${got}`); }
    else if (got.slice(0, 3) !== want.slice(0, 3)) (/^(no sign-in|wrong token|status|speak empty|ws|desktop token: status)/.test(k) ? wrong : other).push(`${k}: ${got.slice(0, 90)} | 2.12.1: ${want.slice(0, 90)}`); }
  bad += wrong.length; console.log(`${wrong.length ? 'FAIL' : 'OK  '} ${launch} ${models}`); for (const w of wrong) console.log('   wrong   ' + w); for (const o of other) console.log('   differs ' + o); }
console.log(bad ? 'dictation FAIL' : 'dictation OK'); process.exit(bad ? 1 : 0);
