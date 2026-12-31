// matrix.mjs DIR NPM_ROOT VERSION WORK PORT [scopes=global,local] [cases=...] [policies=default,allowed]
// DIR holds the web and linux-x64 archives of VERSION. Prints one JSON row per install. Exit 1 when a contract breaks.
// EXPECT=before only records. Every process gets a cleared environment, its own HOME, npm cache, prefix and profile.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [dir, npmRoot, version, workArg, port, scopes = 'global,local', cases = 'good,bit,cut,gone,omit,ignore,ignore-bit,mismatch', policies = 'default'] = process.argv.slice(2);
const work = path.resolve(workArg), node = process.execPath, reg = `http://127.0.0.1:${port}`, before = process.env.EXPECT === 'before';
const component = `@openchamber/web-${process.platform}-${process.arch}`;
fs.mkdirSync(work, { recursive: true, mode: 0o700 }); fs.mkdirSync(work + '/bin', { recursive: true });
for (const [name, target] of [['node', node], ['npm', path.resolve(npmRoot, 'bin/npm-cli.js')]]) { fs.rmSync(`${work}/bin/${name}`, { force: true }); fs.symlinkSync(target, `${work}/bin/${name}`); }
const run = (args, extra = {}, cwd = work, timeout = 600000) => {
  const r = spawnSync(args[0], args.slice(1), { cwd, timeout, encoding: 'utf8', killSignal: 'SIGKILL', env: { HOME: `${work}/home`, PATH: `${work}/bin:/usr/bin:/bin`, ...extra } });
  return { code: r.status ?? r.signal, out: `${r.stdout}${r.stderr}${r.error ? r.error.message : ''}` };
};
const registry = spawn(node, [path.join(import.meta.dirname, 'registry.mjs'), path.resolve(dir), port], { env: { PATH: '/usr/bin:/bin' }, stdio: ['ignore', fs.openSync(`${work}/registry.log`, 'w'), 'inherit'] });
const set = async q => { for (let i = 0; ; i++) try { return await (await fetch(`${reg}/_set?${q}`, { headers: { connection: "close" } })).json(); } catch (e) { if (i > 4) throw e; } };
for (let i = 0; ; i++) { try { await set(`latest=${version}`); break; } catch (e) { if (i > 300) throw e; await new Promise(r => setTimeout(r, 200)); } }
const api = `const [url, desktop] = process.argv.slice(1); const { startWebUiServer } = await import(url);
if (!startWebUiServer) { (await import(url)).start(); console.log('HEALTHY'); process.exit(0); }
const s = await startWebUiServer({ port: 0, host: '127.0.0.1', uiPassword: 'made-up-password-for-tests', attachSignals: false, exitOnShutdown: false, ...(desktop && { desktopClientToken: 'oc_client_desktop_' + Buffer.alloc(32, 7).toString('base64url') }) });
const r = await fetch('http://127.0.0.1:' + s.getPort() + '/health'); console.log(r.status === 200 ? 'HEALTHY' : 'status ' + r.status); await s.stop(); process.exit(0);`;
const wipe = p => { spawnSync('chmod', ['-R', 'u+w', p]); fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 }); };
let failed = 0; const rows = [];
function entries(web, bin, full) {
  const env = { OPENCHAMBER_DATA_DIR: `${work}/home/profile`, OPENCHAMBER_UI_PASSWORD: 'made-up-password-for-tests' };
  const load = file => ['node', '--input-type=module', '-e', `await import(${JSON.stringify('file://' + web + '/build/server/' + file)}); console.log('LOADED')`];
  const server = `file://${web}/build/server/index.js`;
  const list = { cli: [bin, '--version'], api: ['node', '--input-type=module', '-e', api, server], desktop: ['node', '--input-type=module', '-e', api, server, '1'] };
  if (full) Object.assign(list, { addon: load('lib/version-order.js'), voice: load('lib/dictation/local/sherpa-loader.js'), start: ['sh', '-c', '"$0" start --port 48999 && "$0" status && "$0" stop', bin] });
  return Object.fromEntries(Object.entries(list).map(([name, args]) => {
    const r = run(args, env, `${work}/project`, 120000);
    const text = r.out.replaceAll(work, 'WORK');
    return [name, { ok: r.code === 0, code: r.code, named: text.includes(`${component}@${version}`) && /npm install .*@openchamber\/web@/.test(text), text: text.trim().slice(0, 700), raw: r.out }];
  }));
}
try {
  for (const scope of scopes.split(',')) for (const policy of policies.split(',')) for (const name of cases.split(',')) {
    const root = `${work}/target dir`; wipe(root); wipe(`${work}/home`); fs.mkdirSync(root); fs.mkdirSync(`${work}/home/profile`, { recursive: true, mode: 0o700 }); fs.mkdirSync(`${work}/project`, { recursive: true });
    fs.chmodSync(`${work}/home`, 0o700); fs.chmodSync(root, 0o700);
    fs.writeFileSync(`${work}/home/.npmrc`, `registry=${reg}/\nfund=false\naudit=false\nupdate-notifier=false\nfetch-retries=0\n`);
    const global = scope === 'global';
    if (!global) fs.writeFileSync(`${root}/package.json`, JSON.stringify({ name: 'consumer', version: '1.0.0', private: true, ...(policy === 'allowed' && { allowScripts: { '@openchamber/web': true } }) }));
    const flags = [...(global ? ['-g'] : []), '--prefix', root, ...(global && policy === 'allowed' ? ['--allow-scripts=@openchamber/web'] : [])];
    await set('corrupt=&gone=&damage=');
    if (/bit$/.test(name)) await set('corrupt=linux-x64&damage=bit');
    if (name === 'cut') await set('corrupt=linux-x64&damage=cut');
    if (name === 'gone') await set('gone=linux-x64');
    if (name === 'omit') flags.push('--omit=optional');
    if (/^(ignore|mismatch)/.test(name)) flags.push('--ignore-scripts');
    const install = run(['npm', 'install', ...flags, `@openchamber/web@${version}`]);
    const modules = global ? `${root}/lib/node_modules` : `${root}/node_modules`, web = `${modules}/@openchamber/web`;
    const bin = global ? `${root}/bin/openchamber` : `${modules}/.bin/openchamber`;
    const find = () => [`${web}/node_modules`, modules].map(d => `${d}/${component}`).find(d => fs.existsSync(`${d}/package.json`));
    if (name === 'mismatch' && find()) { // A different release copied over the component, as an interrupted manual update would leave it.
      const folder = find(), other = `${folder}.other`; fs.cpSync(folder, other, { recursive: true, verbatimSymlinks: true }); wipe(folder);
      const j = JSON.parse(fs.readFileSync(`${other}/package.json`)); j.version = '0.0.1'; fs.writeFileSync(`${other}/package.json`, JSON.stringify(j)); fs.renameSync(other, folder); }
    const present = fs.existsSync(`${web}/package.json`), whole = Boolean(find()) && name !== 'mismatch';
    const row = { npm: path.basename(npmRoot), version, scope, policy, case: name, install: install.code, web: present, component: whole };
    if (install.code !== 0) row.message = install.out.split('\n').filter(l => /OpenChamber|rejected|incomplete|EINTEGRITY|Install/.test(l)).slice(0, 3).join(' | ').replaceAll(work, 'WORK');
    const problems = [];
    if (!present && install.code === 0) problems.push('no package, exit 0');
    if (present) {
      const full = fs.existsSync(`${web}/build/server/lib/version-order.js`), seen = entries(web, bin, full);
      for (const [entry, r] of Object.entries(seen)) {
        row[entry] = r.ok ? 'ok' : `refuses ${r.code}${r.named ? ', names package and command' : ''}`;
        if (whole !== r.ok) problems.push(`${entry}: ${r.text}`);
        if (!whole && !r.named) problems.push(`${entry} does not explain`);
      }
      if (!whole) {
        const command = seen.api.raw.match(/^\s*(?:Error: .*)?(npm install .*)$/m)?.[1]; row.message = seen.cli.text;
        if (command) {
          await set('corrupt=&gone=&damage=');
          const fixed = run(['sh', '-c', command]); const again = fixed.code === 0 ? entries(web, bin, full) : {};
          row.repair = fixed.code === 0 && Object.values(again).every(r => r.ok) ? 'works' : `fails ${fixed.code} ${fixed.out.slice(-300)} ${JSON.stringify(again).slice(0, 600)}`;
          if (row.repair !== 'works') problems.push('repair');
        } else problems.push('no command');
      }
    }
    const scriptsRun = !name.startsWith('ignore') && !(path.basename(npmRoot) === 'npm12' && policy === 'default');
    if (scriptsRun && name !== 'mismatch' && install.code === 0 && !whole) problems.push('install succeeded without the component');
    if (['good', 'ignore'].includes(name) && install.code !== 0) problems.push(`good install failed: ${install.out.slice(-500)}`);
    if (problems.length) { row.problems = problems; failed++; }
    rows.push(row); console.log(JSON.stringify(row));
  }
} finally { registry.kill(); }
wipe(work);
console.log(`${rows.length} installs, ${failed} with problems`);
process.exit(failed && !before ? 1 : 0);
