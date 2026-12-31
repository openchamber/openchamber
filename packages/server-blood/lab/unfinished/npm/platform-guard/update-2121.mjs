// update-2121.mjs DIR NPM_ROOT NEW WORK PORT CASES(good,bit,cut,gone) WAYS(http,cli) : the published 2.12.1 updates itself with its own code.
// DIR: openchamber-web-2.12.1.tgz, the NEW pair and cache/ with 2.12.1's optional packages. Run it without a network.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [dir, npmRoot, next, workArg, port, cases, ways] = process.argv.slice(2);
const work = path.resolve(workArg), reg = `http://127.0.0.1:${port}`, ui = 48742, base = `http://127.0.0.1:${ui}`;
fs.mkdirSync(`${work}/bin`, { recursive: true, mode: 0o700 }); fs.chmodSync(work, 0o700); process.umask(0o022);
for (const [n, t] of [['node', process.execPath], ['npm', path.resolve(npmRoot, 'bin/npm-cli.js')]]) { fs.rmSync(`${work}/bin/${n}`, { force: true }); fs.symlinkSync(t, `${work}/bin/${n}`); }
const registry = spawn(process.execPath, [path.join(import.meta.dirname, 'registry.mjs'), path.resolve(dir), port], { env: { PATH: '/usr/bin:/bin' }, stdio: ['ignore', fs.openSync(`${work}/registry.log`, 'w'), 'inherit'] });
const wait = ms => new Promise(r => setTimeout(r, ms));
const get = async (u, o) => { try { const r = await fetch(u, { ...o, headers: { connection: 'close' }, signal: AbortSignal.timeout(o?.method ? 90000 : 8000) }); return await r.json(); } catch { return null; } };
while (!await get(`${reg}/_set?latest=${next}`)) await wait(300);
const home = `${work}/home`, prefix = `${work}/prefix`, profile = `${home}/.config/openchamber`, web = `${prefix}/lib/node_modules/@openchamber/web`;
const env = { HOME: home, PATH: `${prefix}/bin:${work}/bin:/usr/bin:/bin`, NPM_CONFIG_PREFIX: prefix, DO_NOT_TRACK: '1', OPENCHAMBER_RELAY_HOST: 'off', OPENCHAMBER_UPDATE_API_URL: `${reg}/v1/update/check` };
const run = (args, timeout = 600000) => { const r = spawnSync(args[0], args.slice(1), { cwd: home, env, encoding: 'utf8', timeout, killSignal: 'SIGKILL' }); return { code: r.status ?? r.signal, out: `${r.stdout}${r.stderr}`.replaceAll(work, 'WORK').trim() }; };
const check = q => get(`${base}/api/openchamber/update-check?appType=web${q ?? ''}`);
const installed = () => { try { return JSON.parse(fs.readFileSync(`${web}/package.json`)).version; } catch { return null; } };
const stop = async () => { run(['openchamber', 'stop'], 60000); await wait(500); spawnSync('pkill', ['-9', '-f', `${prefix}/`]); await wait(500); };
let bad = 0;
try {
  for (const way of ways.split(',')) for (const name of cases.split(',')) {
    await stop(); for (const d of [home, prefix]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
    fs.mkdirSync(profile, { recursive: true, mode: 0o700 }); fs.mkdirSync(prefix, { mode: 0o755 }); fs.chmodSync(home, 0o700); fs.chmodSync(`${home}/.config`, 0o700);
    fs.writeFileSync(`${home}/.npmrc`, `registry=${reg}/\nfund=false\naudit=false\nupdate-notifier=false\nfetch-retries=0\n`);
    fs.writeFileSync(`${profile}/settings.json`, JSON.stringify({ themeId: 'proof', proofKey: 'значення', serverUpdateChannel: 'stable' })); fs.writeFileSync(`${profile}/own-file`, 'data');
    await get(`${reg}/_set?corrupt=&gone=&damage=`);
    const first = run(['npm', 'install', '-g', '@openchamber/web@2.12.1']);
    const served = run(['openchamber', 'serve', '--port', String(ui)], 120000);
    let info; for (let i = 0; i < 60 && !(info = await check()); i++) await wait(1000);
    const row = { npm: path.basename(npmRoot), way, case: name, first: first.code, before: info?.currentVersion, offers: info?.version };
    if (!info) row.start = `${first.out.slice(-300)} ${served.out.slice(-300)}`;
    if (name === 'bit' || name === 'cut') await get(`${reg}/_set?corrupt=linux-x64&damage=${name}`);
    if (name === 'gone') await get(`${reg}/_set?gone=linux-x64`);
    const t = Date.now(), log = `${profile}/update-install.log`;
    if (way === 'cli') { const r = run(['openchamber', 'update']); row.update = { code: r.code, sees: r.out.split('\n').filter(l => /fail|error|OpenChamber|install|updat/i.test(l)).slice(-7).join(' | ').slice(0, 900) }; await wait(3000); }
    else {
      row.update = await get(`${base}/api/openchamber/update-install`, { method: 'POST' });
      const logged = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
      for (let i = 0; i < 400; i++) { await wait(1000); const s = await check('&updateStatus=true'); if (s?.currentVersion === next || s?.code) break; if (/npm error|failed/i.test(logged()) && s && i > 5) break; if (!s && /did not start|needs @openchamber/.test(logged())) break; }
      await wait(8000); row.log = logged().split('\n').filter(l => /npm error (code|Open|npm)|OpenChamber needs|failed|restart|not found|rejected|success/i.test(l)).slice(-8).join(' | ').replaceAll(work, 'WORK').slice(0, 1100);
    }
    row.seconds = Math.round((Date.now() - t) / 1000);
    row.serving = (await check())?.currentVersion ?? 'down'; row.status = (await get(`${base}/api/openchamber/update-check?appType=web&updateStatus=true`))?.code ?? null; row.mark = fs.existsSync(`${profile}/update-install.failed`);
    row.installed = installed(); row.command = run(['openchamber', '--version'], 60000); row.command.out = row.command.out.slice(0, 500);
    const data = () => fs.readFileSync(`${profile}/own-file`, 'utf8') === 'data' && fs.readFileSync(`${profile}/settings.json`, 'utf8').includes('значення'); row.data = data();
    if (row.serving === 'down') {
      await get(`${reg}/_set?corrupt=&gone=&damage=`); const command = row.command.out.match(/npm install .*/)?.[0]?.replaceAll('WORK', work);
      const fix = command ? run(['sh', '-c', command]) : { code: 'no command' }; const again = fix.code === 0 ? run(['openchamber', 'serve', '--port', String(ui)], 120000) : null; await wait(3000);
      row.recovery = { command: command?.replaceAll(work, 'WORK'), code: fix.code, start: again?.code, out: again?.code ? again.out.slice(-400) : undefined, serving: (await check())?.currentVersion ?? 'down', data: data() };
    }
    const ok = row.data && (name === 'good' ? row.serving === next : row.serving !== 'down' || row.recovery?.serving === next); if (!ok) bad++;
    console.log(JSON.stringify({ ok, ...row }));
  }
} finally { await stop(); registry.kill(); for (const d of [home, prefix]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
console.log(`updates with problems: ${bad}`); process.exit(bad ? 1 : 0);
