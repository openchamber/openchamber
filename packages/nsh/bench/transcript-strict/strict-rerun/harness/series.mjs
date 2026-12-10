import { spawn, execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadavg } from 'node:os';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const harness = dirname(fileURLToPath(import.meta.url));
const repo = process.env.BENCH_REPO ?? resolve(harness, '../../../../..');
const root = resolve(process.env.BENCH_ROOT);
const idleFloor = Number(process.env.BENCH_IDLE_SECONDS ?? 60);
if (!Number.isFinite(idleFloor) || idleFloor < 30) throw new Error('BENCH_IDLE_SECONDS must be at least 30');
const unattended = process.env.BENCH_UNATTENDED === '1';
const deadline = Number(process.env.BENCH_DEADLINE_EPOCH ?? Infinity) * 1000;
const { CdpClient, findPageTarget } = await import(pathToFileURL(join(repo, 'scripts/perf/cdp.mjs')));
const { session, messages } = JSON.parse(readFileSync(join(root, 'recording/session.json')));
const meta = JSON.parse(readFileSync(join(root, 'recording/meta.json')));
const nsApp = process.env.BENCH_NSH_APP ?? join(repo, 'packages/nsh/.nsh/out/NSHStrict.app');
const elDir = join(repo, 'packages/electron');
const elApp = join(elDir, 'node_modules/electron/dist/Electron.app');
const wsPid = Number(execFileSync('/usr/bin/pgrep', ['-x', 'WindowServer'], { encoding: 'utf8' }).split('\n')[0]);
const mode = process.argv[2] ?? 'pilot';
const electronWide = mode === 'electron-wide-trace';
const electronTrace = mode === 'electron-scroll-trace' || electronWide;
const streamWire = JSON.parse(readFileSync(join(root, 'recording/stream-wire.json')));
const recordedPrompt = streamWire.find(({ wire }) => wire.type === 'session.inbox.enqueued').wire.data;
const streamedSteps = Object.fromEntries(streamWire.filter(({ wire }) => wire.type === 'session.text.ended').map(({ wire }) => [wire.data.assistantMessageID, [...wire.data.text].length]));
const lastHistoryRecord = messages.at(-1).info.id;
const output = join(root, `${mode}-${Date.now()}`);
mkdirSync(output);
const control = async (action) => {
  const result = await fetch(`http://127.0.0.1:54985/__bench/${action}`);
  const data = await result.json();
  if (!result.ok) throw new Error(`${action}: ${JSON.stringify(data)}`);
  return data;
};
const cmd = (file, args) => execFileSync(file, args, { encoding: 'utf8', timeout: 8000 }).trim();
const read = (path) => existsSync(path) ? readFileSync(path, 'utf8') : '';
const until = async (label, fn, timeout = 15000, gap = 100) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(gap);
  }
  throw new Error(`Timed out: ${label}`);
};
const processes = () => cmd('/bin/ps', ['-axo', 'pid=,ppid=,comm=']).split('\n').map((line) => {
  const [, pid, ppid, executable] = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line) ?? [];
  return { pid: Number(pid), ppid: Number(ppid), executable };
});
const load = () => Number(cmd('/usr/sbin/sysctl', ['-n', 'vm.loadavg']).split(/\s+/)[1]);
const screen = (pid) => JSON.parse(cmd(join(root, 'window-state'), [String(pid)]));
const psCpu = (pid) => ({ at: Date.now(), seconds: cmd('/bin/ps', ['-o', 'time=', '-p', String(pid)]).split(':').reduce((sum, unit) => 60 * sum + Number(unit), 0) });
const percent = (a, b) => 100000 * (b.seconds - a.seconds) / (b.at - a.at);
const inputIdle = () => {
  const hit = cmd('/usr/sbin/ioreg', ['-r', '-c', 'IOHIDSystem', '-d', '1']).match(/"HIDIdleTime" = (\d+)/);
  return hit ? Number(hit[1]) / 1e9 : null;
};
const focusLoss = (sample) => {
  let app = null;
  if (sample.frontPid > 0) {
    try { app = cmd('/bin/ps', ['-p', String(sample.frontPid), '-o', 'comm=']); } catch {}
  }
  return Object.assign(new Error(`lost foreground: ${app ?? 'unknown app'} (PID ${sample.frontPid}), HID idle ${sample.hidIdleSeconds ?? 'unknown'}s`), {
    focusLoss: { at: sample.at ?? Date.now(), pid: sample.frontPid, app, hidIdleSeconds: sample.hidIdleSeconds ?? null },
  });
};
const disk = () => Number(cmd('/bin/df', ['-Pk', '/System/Volumes/Data']).split('\n').at(-1).split(/\s+/)[3]);
const foreignBuilds = () => processes().filter((entry) => /(?:^|\/)(?:nsh|Xvfb|cargo|rustc)(?:$|\s)/.test(entry.executable));
const assertQuiet = (diagnostic = false) => {
  if (load() > 12) throw new Error('one-minute load exceeds 12');
  if (disk() < 41943040) throw new Error('free disk below 40 GiB');
  if (!diagnostic && foreignBuilds().length) throw new Error('foreign nsh, Xvfb, cargo or rustc process present');
};
const footprint = (pid) => {
  const out = cmd('/usr/bin/footprint', ['-p', String(pid)]);
  return out.match(/Physical footprint:\s*([\d.]+\s*\w+)/i)?.[1] ?? out.match(/phys_footprint:\s*([\d.]+\s*[A-Z]+)/)?.[1] ?? out.match(/Footprint:\s*([\d.]+\s*[A-Z]+)/)?.[1] ?? null;
};
const stateHtml = `(() => {
  const el = document.querySelector('[data-scrollbar="chat"]');
  const debug = window.__opencodeDebug;
  return { href: location.href, w: innerWidth, h: innerHeight, focus: document.hasFocus(), visible: document.visibilityState,
    records: Math.max(-1, ...[undefined, ${JSON.stringify(session.directory)}, '/private' + ${JSON.stringify(session.directory)}].map(dir => debug?.getCachedMessageCount(${JSON.stringify(session.id)}, dir) ?? -1)),
    selected: debug?.diagnoseSessionDirectory?.(${JSON.stringify(session.id)})?.routedDirectory ?? null,
    debug: !!debug,
    viewport: el ? [el.clientWidth, el.clientHeight, el.scrollHeight, el.scrollTop] : null,
    body: document.body?.innerText.slice(0, 500) ?? "" };
})()`;
const old = `(() => {
  const el = document.querySelector('[data-scrollbar="chat"]');
  el.scrollTop = 0;
  const button = [...el.querySelectorAll('button')].find(button => /load older messages/i.test(button.textContent));
  if (button && !button.disabled) button.click();
  return !!button;
})()`;
const drive = `new Promise((finish) => {
  const scroll = document.querySelector('[data-scrollbar="chat"]');
  const origin = scroll.scrollTop;
  let last = origin;
  let distance = 0;
  let ticks = 0;
  let frames = 0;
  let end = false;
  const observed = () => { distance += Math.abs(scroll.scrollTop - last); last = scroll.scrollTop; };
  const frame = () => { if (!end) { frames++; requestAnimationFrame(frame); } };
  requestAnimationFrame(frame);
  scroll.addEventListener('scroll', observed, {passive: true});
  ${electronTrace ? "performance.mark('OpenChamberScrollStart');" : ''}
  const startedAt = Date.now();
  const start = performance.now();
  const timer = setInterval(() => {
    const elapsed = performance.now() - start;
    if (elapsed >= 15000) {
      clearInterval(timer);
      end = true;
      scroll.removeEventListener('scroll', observed);
      ${electronTrace ? "performance.mark('OpenChamberScrollEnd');" : ''}
      finish({ startedAt, endedAt: Date.now(), elapsed, distance, ticks, frames, origin, last });
      return;
    }
    const phase = (2.77 * elapsed) % 24000;
    scroll.scrollTop = origin - Math.min(phase, 24000 - phase);
    ticks++;
  }, 16);
})`;
const stats = (rows, interval, appPid, pids) => {
  const { startedAt, endedAt } = interval;
  const relevant = rows.filter((r) => r.at >= startedAt - 130 && r.at <= endedAt + 130);
  const bad = relevant.find((r) => r.frontPid !== appPid || r.bounds.length === 0);
  if (bad) throw focusLoss(bad);
  if (relevant.length < (endedAt - startedAt) / 180) throw new Error(`foreground sampling incomplete (${relevant.length} observations)`);
  const nearest = (at) => relevant.reduce((a, b) => Math.abs(a.at - at) < Math.abs(b.at - at) ? a : b);
  const a = nearest(startedAt), b = nearest(endedAt);
  return Object.fromEntries(Object.entries(pids).map(([name, pid]) => [name, a.cpu[pid] == null || b.cpu[pid] == null ? null : (b.cpu[pid] - a.cpu[pid]) * 100000 / (b.at - a.at)]));
};
const active = new Set();
let userReturned = false;
const stop = (pid) => { if (pid && active.has(pid)) { try { process.kill(pid, 'SIGTERM'); } catch {} active.delete(pid); } };
const standLog = join(output, 'stand.log');
const stand = spawn(process.execPath, [join(harness, 'stand.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
active.add(stand.pid);
for (const pipe of [stand.stdout, stand.stderr]) pipe.on('data', (buf) => appendFileSync(standLog, buf));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { for (const pid of active) stop(pid); process.exit(1); });
let backend;
try {
  backend = await until('isolated web server', () => {
    if (stand.exitCode !== null) throw new Error(`isolated server exited: ${read(standLog).slice(-3000)}`);
    const line = read(standLog).split('\n').find((line) => line.startsWith('{"url":'));
    return line && JSON.parse(line);
  }, 140000, 300);
  console.log('server', JSON.stringify(backend));
  const results = [];
  const conduct = async (kind, pair) => {
    const result = { kind, pair, reason: null, loadBefore: load(), freeKiB: disk() };
    const dir = join(output, `${pair}-${kind}`);
    mkdirSync(dir);
    const log = join(dir, 'app.log');
    result.hidIdleBefore = unattended ? null : inputIdle();
    let setupIdleCheck;
    const command = join(dir, 'command');
    const ns = kind === 'NSH';
    const app = ns ? nsApp : elApp;
    const appName = cmd('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleExecutable', join(app, 'Contents/Info.plist')]);
    let pid, tracked, renderer, browser, replayStarted = false;
    let traceRunning = false;
    let layers;
    let reactTarget = null;
    const loads = [result.loadBefore];
    const loadTimer = setInterval(() => loads.push(loadavg()[0]), 1000);
    const probe = async (text, prefix = `${text} `, timeout = 6000) => {
      const at = Date.now();
      writeFileSync(`${command}.new`, text);
      renameSync(`${command}.new`, command);
      if (prefix === null) return;
      return until(prefix, () => {
        const mark = [...read(log).matchAll(/^\[oc-perf\] (\d+) (.+)$/gm)].find(([, t, line]) => Number(t) >= at && line.startsWith(prefix));
        return mark && { at: Number(mark[1]), body: mark[2].slice(prefix.length) };
      }, timeout, 40);
    };
    try {
      if (Date.now() + 90000 >= deadline) throw new Error('foreground reservation nearly over');
      if (!unattended && (result.hidIdleBefore === null || result.hidIdleBefore < idleFloor)) {
        userReturned = true;
        throw new Error(`HID idle ${result.hidIdleBefore ?? 'unavailable'}s, need ${idleFloor}s before launching a foreground app`);
      }
      result.foreign = foreignBuilds();
      if (result.foreign.length && mode !== 'electron-bringup' && !electronTrace) throw new Error('foreign nsh, Xvfb, cargo or rustc process present');
      if (result.loadBefore > 12) throw new Error(`one-minute load ${result.loadBefore} exceeds 12 before round`);
      if (result.freeKiB < 41943040) throw new Error('free disk below 40 GiB');
      await control('reset');
      mkdirSync(join(dir, 'home'));
      const env = ns ? { OPENCHAMBER_NSH_COMMAND: command, OPENCHAMBER_NSH_SERVER: backend.url, OPENCHAMBER_NSH_PROJECT: backend.project }
        : { OPENCHAMBER_ELECTRON_DEV: '1', OPENCHAMBER_ELECTRON_USE_BUNDLED_UI: '1', OPENCHAMBER_DESKTOP_USER_DATA_DIR: join(dir, 'profile'), OPENCHAMBER_DATA_DIR: join(dir, 'oc-data'), OPENCHAMBER_SERVER_URL: backend.url, OPENCHAMBER_SKIP_LOCAL_SERVER: '1', OPENCHAMBER_ELECTRON_REMOTE_DEBUGGING_PORT: '54987', BENCH_WINDOW_HEIGHT: process.env.BENCH_WINDOW_HEIGHT ?? '800', BENCH_WINDOW_WIDTH: process.env.BENCH_WINDOW_WIDTH ?? '1280' };
      const beforePids = new Set(processes().filter((entry) => entry.executable.endsWith(`/Contents/MacOS/${appName}`)).map(({ pid }) => pid));
      cmd('/usr/bin/open', ['-n', '--stdout', log, '--stderr', log, ...Object.entries({ HOME: join(dir, 'home'), ...env }).flatMap(([name, value]) => ['--env', `${name}=${value}`]), app,
        ...(ns ? [] : ['--args', join(elDir, 'strict-bench-entry.mjs'), '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', '--disable-features=MacAppCodeSignClone'])]);
      pid = await until('isolated app PID', () => processes().find((entry) => entry.executable.endsWith(`/Contents/MacOS/${appName}`) && !beforePids.has(entry.pid))?.pid, 8000);
      active.add(pid);
      result.pid = pid;
      if (!unattended) setupIdleCheck = setInterval(() => {
        const idle = inputIdle();
        if (idle !== null && idle >= 2) return;
        userReturned = true;
        stop(pid);
      }, 500);
      await until('macOS foreground and visible window', () => { const s = screen(pid); return s.frontPid === pid && s.bounds.length > 0; }, 15000, 300);
      const evaluate = async (expression) => {
        const value = await renderer.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
        return value.result.value;
      };
      const nativeState = async () => JSON.parse((await probe('state')).body);
      const ready = async () => {
        const os = screen(pid);
        if (os.frontPid !== pid || !os.bounds.length) throw focusLoss(os);
        const state = ns ? JSON.parse((await probe('readiness')).body) : await evaluate(stateHtml);
        if (ns ? !state.active || !state.keyWindow || !state.visible || !state.occlusionVisible || state.miniaturized : !state.focus || state.visible !== 'visible') throw new Error(`window rejected: ${JSON.stringify(state)}`);
        const [width, height] = ns ? state.contentSize : [state.w, state.h];
        if (width !== 1280 || height !== 800) throw new Error(`expected 1280x800 content, got ${width}x${height}`);
        return { os, state };
      };
      const pids = { main: pid, windowServer: wsPid, webServer: backend.serverPid };
      if (ns) {
        await probe(`open ${session.id}`, null);
        await delay(1200);
        await probe('park', null);
        await delay(650);
        result.history = await until('native live history', async () => { const s = await nativeState(); result.nativeProbe = s; return s.loaded && s.nativeRows === messages.length && s.viewRows > 100 && s.offset > 12000 && s; }, 25000, 250);
        await probe('park', null);
      } else {
        const target = await findPageTarget(54987);
        renderer = new CdpClient(target.webSocketDebuggerUrl);
        await renderer.connect();
        const version = await (await fetch('http://127.0.0.1:54987/json/version')).json();
        browser = new CdpClient(version.webSocketDebuggerUrl);
        await browser.connect();
        const page = await until('desktop finished initial navigation', async () => { const s = await evaluate(stateHtml); return s.href.includes('/index.html') && s; });
        const url = new URL(page.href);
        url.searchParams.set('session', session.id);
        await renderer.send('Page.navigate', { url: url.href });
        await delay(1100);
        result.historyInitial = await until('React real transcript', async () => { const s = await evaluate(stateHtml); result.reactProbe = s; return s.records > 0 && s.viewport && s; }, 25000, 300);
        reactTarget = result.historyInitial.selected;
        if (!reactTarget) throw new Error('React has no routed directory');
        await evaluate(`window.__opencodeDebug.benchmarkFullHistory(${JSON.stringify(session.id)}, ${JSON.stringify(reactTarget)})`);
        const measureLayout = `(() => {
          const rect = (el) => {
            if (!el) return null;
            const { x, y, width, height } = el.getBoundingClientRect();
            return { x, y, width, height };
          };
          return {
            scroller: rect(document.querySelector('[data-scrollbar="chat"]')),
            rightSlot: rect(document.querySelector('[data-right-slot]')),
            workStatus: rect(document.querySelector('[data-theme-part="work-status"]')),
          };
        })()`;
        result.layout = await evaluate(measureLayout);
        if (electronWide) {
          await evaluate(`(() => {
            const toggle = document.querySelector('[data-work-status-toggle][aria-pressed="true"]');
            if (toggle) toggle.click();
            const right = document.querySelector('[data-right-slot]');
            if (right) right.style.setProperty('display', 'none', 'important');
          })()`);
          result.layoutWide = await until('expanded Electron scroll viewport', async () => {
            const layout = await evaluate(measureLayout);
            return layout.scroller?.width >= 950 && layout;
          });
        }
        result.history = await evaluate(stateHtml);
        const actual = await evaluate(`window.__opencodeDebug.getAllMessages().map(({id, role, pending, synthetic}) => ({id, role, pending, synthetic}))`);
        const expectedIds = new Set(messages.map(({info}) => info.id));
        const actualIds = new Set(actual.map(({id}) => id));
        result.history.extra = actual.filter(({id}) => !expectedIds.has(id));
        result.history.missing = [...expectedIds].filter(id => !actualIds.has(id));
        if (result.history.records !== messages.length + result.history.extra.length || result.history.extra.some(({ role }) => role !== 'location-switched') || result.history.missing.length) throw new Error(`React history differs: extra ${JSON.stringify(result.history.extra)}, missing ${JSON.stringify(result.history.missing.slice(0, 10))}`);
        await evaluate(`document.querySelector('[data-scrollbar="chat"]').scrollTop = Number.MAX_SAFE_INTEGER`);
        const info = (await browser.send('SystemInfo.getProcessInfo')).processInfo;
        result.electronProcesses = info;
        for (const p of info) if (p.id !== pid) pids[`${p.type}:${p.id}`] = p.id;
        if (electronTrace) {
          renderer.on('LayerTree.layerTreeDidChange', (event) => { layers = event.layers; });
          await renderer.send('LayerTree.enable');
        }
      }
      await delay(1600);
      if (!ns) {
        await evaluate(`document.querySelector('[data-scrollbar="chat"]').dispatchEvent(new WheelEvent('wheel', {bubbles: true, deltaY: -1}))`);
        await delay(300);
      }
      result.beforeScroll = await ready();
      if (mode === 'electron-bringup') return result;
      const rows = [];
      const monitor = spawn(join(root, 'window-state'), [String(pid), ...new Set(Object.values(pids).map(String))], { stdio: ['ignore', 'pipe', 'ignore'] });
      active.add(monitor.pid);
      tracked = monitor.pid;
      clearInterval(setupIdleCheck);
      createInterface({ input: monitor.stdout }).on('line', (line) => {
        const sample = JSON.parse(line);
        rows.push(sample);
        appendFileSync(join(dir, 'samples.jsonl'), `${line}\n`);
        if (!unattended && (sample.hidIdleSeconds === null || sample.hidIdleSeconds < 2)) {
          userReturned = true;
          stop(pid);
          stop(tracked);
        }
      });
      await delay(400);
      result.idleMemory = Object.fromEntries(Object.entries(pids).filter(([k]) => k !== 'windowServer' && k !== 'webServer').map(([k, p]) => [k, footprint(p)]));
      assertQuiet(electronTrace);
      if (electronTrace) {
        writeFileSync(join(dir, 'layers-before.json'), JSON.stringify(layers ?? [], null, 2));
        await browser.send('Tracing.start', { transferMode: 'ReturnAsStream', categories: 'cc,viz,gpu,benchmark,blink.user_timing' });
        traceRunning = true;
      }
      const beforeScrollWS = psCpu(wsPid);
      if (ns) {
        const started = await probe('scroll', 'scroll-start');
        const end = await until('native scroll ended', () => {
          const match = [...read(log).matchAll(/^\[oc-perf\] (\d+) scroll-end (\S+) (\S+) (\S+)$/gm)].find(([, at]) => Number(at) >= started.at);
          return match && { startedAt: started.at, endedAt: Number(match[1]), distance: Number(match[2]), ticks: Number(match[3]), elapsed: Number(match[4]) };
        }, 17000, 40);
        result.scroll = end;
      } else result.scroll = await evaluate(drive);
      const afterScrollWS = psCpu(wsPid);
      await delay(250);
      result.scroll.cpu = stats(rows, result.scroll, pid, pids);
      result.scroll.cpu.windowServer = percent(beforeScrollWS, afterScrollWS);
      result.afterScroll = await ready();
      if (Math.abs(result.scroll.distance - 41550) > 830 || result.scroll.ticks < 850 || (!ns && result.scroll.frames < 750)) throw new Error(`unmatched scroll: ${JSON.stringify(result.scroll)}`);
      result.scrollMemory = Object.fromEntries(Object.entries(pids).filter(([k]) => k !== 'windowServer' && k !== 'webServer').map(([k, p]) => [k, footprint(p)]));
      if (electronTrace) {
        writeFileSync(join(dir, 'layers-after.json'), JSON.stringify(layers ?? [], null, 2));
        const capture = browser.once('Tracing.tracingComplete', 60000);
        await browser.send('Tracing.end');
        traceRunning = false;
        const { stream } = await capture;
        if (!stream) throw new Error('missing Chromium trace stream');
        for (;;) {
          const { data, eof, base64Encoded } = await browser.send('IO.read', { handle: stream, size: 1048576 });
          appendFileSync(join(dir, 'chromium-trace.json'), base64Encoded ? Buffer.from(data, 'base64') : data);
          if (eof) break;
        }
        await browser.send('IO.close', { handle: stream });
        return result;
      }
      if (ns) await probe('park', null);
      else await evaluate(`window.dispatchEvent(new CustomEvent('openchamber:chat-force-scroll-bottom', {detail: {sessionId: ${JSON.stringify(session.id)}}}))`);
      await delay(1600);
      result.beforeStream = await ready();
      assertQuiet();
      const beforeStreamWS = psCpu(wsPid);
      if (ns) {
        await probe('send', null);
        await until('native prompt started fixture replay', async () => (await control('status')).startedAt, 5000, 50);
      } else await control('play');
      replayStarted = true;
      const readTail = () => ns ? probe('tail').then(({ body }) => JSON.parse(body)) : evaluate(`window.__opencodeDebug.benchmarkTail(${JSON.stringify(session.id)}, ${JSON.stringify(reactTarget)}, ${JSON.stringify(lastHistoryRecord)})`);
      await delay(5000);
      result.duringStream = ns ? await nativeState() : await evaluate(stateHtml);
      result.duringTail = await readTail();
      result.stream = await until('recorded replay completed', async () => (await control('status')).result, meta.streamSeconds * 1000 + 4000, 80);
      const afterStreamWS = psCpu(wsPid);
      await delay(250);
      result.stream.cpu = stats(rows, result.stream, pid, pids);
      result.stream.cpu.windowServer = percent(beforeStreamWS, afterStreamWS);
      result.afterStream = await ready();
      result.streamEnd = ns ? await nativeState() : await evaluate(stateHtml);
      result.endTail = await readTail();
      if (result.stream.minimumListeners < 1 || result.stream.maxDelay > 120 || Math.abs(result.stream.elapsed - meta.streamSeconds * 1000) > 120) throw new Error('stream replay did not deliver recorded frames on cadence');
      if (ns ? !result.duringStream.busy || result.streamEnd.busy || result.streamEnd.turns <= result.history.turns : result.streamEnd.records <= messages.length || result.duringStream.records <= messages.length) throw new Error('client did not show the recorded turn through its live transcript');
      const observedText = ns
        ? result.endTail.tail.filter(({ id }) => id in streamedSteps).reduce((sum, { textCharacters }) => sum + textCharacters, 0)
        : result.endTail.text.filter((text) => text !== recordedPrompt.item.payload.text).reduce((sum, text) => sum + [...text].length, 0);
      result.stream.clientTextCharacters = observedText;
      if (observedText !== meta.streamCharacters) throw new Error(`client completed ${observedText}/${meta.streamCharacters} streamed characters`);
      result.streamMemory = Object.fromEntries(Object.entries(pids).filter(([k]) => k !== 'windowServer' && k !== 'webServer').map(([k, p]) => [k, footprint(p)]));
    } catch (error) {
      result.reason = userReturned ? `Physical input returned; foreground work stopped (${error.message})` : error.message;
      if (error.focusLoss) result.focusLoss = error.focusLoss;
      if (read(log)) result.logTail = read(log).slice(-1200);
    } finally {
      clearInterval(loadTimer);
      clearInterval(setupIdleCheck);
      result.loadAfter = load();
      result.loadMax = Math.max(result.loadAfter, ...loads);
      if (result.loadMax > 12 && !result.reason) result.reason = `one-minute load peaked at ${result.loadMax}, above 12`;
      if (disk() < 41943040 && !result.reason) result.reason = 'free disk below 40 GiB after round';
      if (foreignBuilds().length && !result.reason) result.reason = 'foreign build present after round';
      if (traceRunning) await browser?.send('Tracing.end').catch(() => {});
      renderer?.close(); browser?.close();
      stop(tracked); stop(pid);
      if (pid) await until('finished app PID', () => !processes().some((entry) => entry.pid === pid), 6000).catch(() => { result.reason ??= 'owned app did not exit after SIGTERM'; try { process.kill(pid, 'SIGKILL'); } catch {} });
      if (replayStarted && result.reason && !userReturned) await until("replay drained before reset", async () => (await control("status")).result, 26000, 250).catch(() => {});
      writeFileSync(join(dir, 'result.json'), JSON.stringify(result, null, 2));
      console.log(JSON.stringify(result));
    }
    return result;
  };
  const firstPair = Number(process.env.BENCH_FIRST_PAIR ?? 1);
  const maxPairs = Number(process.env.BENCH_PAIRS ?? 1);
  if (!Number.isSafeInteger(firstPair) || firstPair < 1 || !Number.isSafeInteger(maxPairs) || maxPairs < 1 || maxPairs > 2) throw new Error('Use one or two pairs per foreground batch');
  for (let pair = firstPair; pair < firstPair + maxPairs; pair++) {
    const order = mode === 'electron-bringup' || mode === 'electron-pilot' || electronTrace ? ['Electron'] : pair % 2 ? ['NSH', 'Electron'] : ['Electron', 'NSH'];
    const paired = [];
    for (const app of order) {
      paired.push(await conduct(app, pair));
      if (userReturned) break;
    }
    if (paired.length === 2) {
      const rejected = paired.find((row) => row.reason);
      if (rejected) {
        for (const row of paired) row.reason ??= `paired ${rejected.kind} sample rejected: ${rejected.reason}`;
      } else {
        const gap = Math.abs(paired[0].scroll.distance - paired[1].scroll.distance);
        if (gap > 415.5) for (const row of paired) row.reason = `paired actual scroll distances differ by ${Math.round(gap)} px, above 1% of target`;
      }
      for (const row of paired) writeFileSync(join(output, `${pair}-${row.kind}`, 'result.json'), JSON.stringify(row, null, 2));
    }
    results.push(...paired);
    writeFileSync(join(output, 'results.json'), JSON.stringify(results, null, 2));
    if (userReturned) { process.exitCode = 3; break; }
  }
  writeFileSync(join(output, 'results.json'), JSON.stringify(results, null, 2));
  console.log(output);
} finally {
  stop(stand.pid);
  if (stand.exitCode === null && stand.signalCode === null) await new Promise((done) => stand.once('exit', done));
}
