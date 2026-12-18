import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const [helper, source, fixed, site] = process.argv.slice(2);
const entry = path.join(source, 'bundle.tsx');
const metadata = path.join(source, '.nsh/rust-describe/description.json');
const template = fs.readFileSync(path.join(fixed, 'index.html'), 'utf8');
const tag = id => new RegExp(`(<script[^>]*id="${id}"[^>]*>)([\\s\\S]*?)(</script>)`);
const app = JSON.parse(template.match(tag('nsh-app'))[2]);
const fetches = JSON.parse(template.match(tag('nsh-fetch'))[2]);
const pinnedModules = new Set([app.code, ...Object.values(app.chunks)]);
const escapeJSON = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const publish = (file, data) => {
  const dest = path.join(site, file);
  fs.writeFileSync(`${dest}.tmp`, data);
  fs.renameSync(`${dest}.tmp`, dest);
};
const stamp = () => Date.now();
let version = 0, revision = 0, timer, busy = false, changedAt = stamp();
let previous;

function changed() {
  revision++;
  changedAt = stamp();
  clearTimeout(timer);
  timer = setTimeout(run, 140);
}

function run() {
  if (busy) return;
  busy = true;
  const current = revision;
  const editedAt = changedAt;
  const start = performance.now();
  // A fresh directory per build (never reused across restarts): the bundler then creates new files
  // and never writes into an existing inode that a cut or green may share by hard link.
  const generation = `live-${Date.now().toString(36)}-${++version}`;
  const dir = path.join(site, generation);
  fs.rmSync(dir, { force: true, recursive: true });
  publish('live-status.json', JSON.stringify({ state: 'building', editedAt }));
  const child = spawn(helper, [entry, metadata, dir], { cwd: source, stdio: ['ignore', 'ignore', 'pipe'] });
  let error = '';
  child.stderr.setEncoding('utf8').on('data', text => { error += text; });
  child.on('error', err => { error += String(err); });
  child.on('close', code => {
    busy = false;
    let retained = false;
    try {
      if (current !== revision) return;
      if (code !== 0) throw Error(error || `bundler exited ${code}`);
      const output = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8'));
      const chunks = Object.fromEntries(output.chunks.map(chunk => [chunk, `${generation}/${chunk}`]));
      const next = { ...app, code: `${generation}/bundle.js`, chunks, entryChunks: output.entryChunks, nativeExports: output.nativeExports };
      delete next.linked;
      const nextFetch = fetches.filter(url => !pinnedModules.has(url));
      const html = template.replace(tag('nsh-app'), (_, open, __, close) => open + escapeJSON(next) + close)
        .replace(tag('nsh-fetch'), (_, open, __, close) => open + escapeJSON(nextFetch) + close);
      publish('index.html', html);
      retained = true;
      publish('live-status.json', JSON.stringify({ state: 'ready', generation, editedAt, readyAt: stamp(), bundleMs: Math.round(performance.now() - start) }));
      if (previous) fs.rmSync(path.join(site, previous), { force: true, recursive: true });
      previous = generation;
    } catch (err) {
      publish('live-status.json', JSON.stringify({ state: 'error', editedAt, error: String(err) }));
    } finally {
      if (!retained) fs.rmSync(dir, { force: true, recursive: true });
      if (current !== revision) run();
    }
  });
}

for (const dir of ["src", "theme", "../ui/src"]) fs.watch(path.join(source, dir), { recursive: true }, changed);
fs.watch(source, (_, file) => {
  if (file && /^(bundle\.tsx|nsh\.json)$/.test(file)) changed();
});
if (process.env.WARM_BUNDLE === '1') changed();
