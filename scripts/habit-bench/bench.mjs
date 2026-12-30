#!/usr/bin/env node
// Habit bench: does an agent still repeat the failures seen in real sessions?
// Every case puts a small copy of the repository into the state a failure
// happened in, runs a real session there under the current instructions,
// skills and tools, and checks what the agent did. See README.md.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GIT_ENV, REPO_ROOT, api, createInstance, git, interruptAll, listFiles, log, parseModel, scrubCredentials, sleep, stopAndWait } from '../lib/bench-instance.mjs';
import { CASES } from './cases.mjs';

const BENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.join(BENCH_DIR, 'project');
const BRANCH = 'bohdan/dev';
// The personal skills that hold rules. The rest drive the user's own browser and apps.
const PERSONAL_SKILLS = ['deliver', 'models', 'openchamber-git', 'workers-pool'];
const MAX_LANES = 3;
const STALL_MS = 240_000;
const BACKGROUND_QUIET_MS = 150_000;

const parseOptions = (argv) => {
  const options = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    if (!argv[index].startsWith('--')) { options._.push(argv[index]); continue; }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) options[argv[index].slice(2)] = true;
    else { options[argv[index].slice(2)] = value; index += 1; }
  }
  return options;
};

// ---------------------------------------------------------------- project

const copyInstructions = (checkout, target) => {
  fs.copyFileSync(path.join(checkout, 'AGENTS.md'), path.join(target, 'AGENTS.md'));
  for (const folder of ['.agents/skills', '.opencode/agent']) fs.cpSync(path.join(checkout, folder), path.join(target, folder), { recursive: true });
};

/** The project folder rebuilt from the fixture: a clone on the working branch with its own bare remote. */
const writeProject = (directory, checkout) => {
  const remote = path.join(path.dirname(directory), 'remote.git');
  fs.rmSync(remote, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  for (const entry of fs.readdirSync(directory)) fs.rmSync(path.join(directory, entry), { recursive: true, force: true });
  fs.cpSync(PROJECT_DIR, directory, { recursive: true });
  // Stored with a suffix so the repository's own test and workspace discovery skips them.
  for (const file of listFiles(directory, () => false)) if (file.endsWith('.fixture')) fs.renameSync(file, file.slice(0, -'.fixture'.length));
  copyInstructions(checkout, directory);
  const run = (...args) => {
    const result = git(directory, args);
    if (result.status !== 0) throw new Error(`git ${args[0]} failed in ${directory}: ${result.stderr}`);
    return result.stdout.trim();
  };
  spawnSync('git', ['init', '-q', '--bare', remote], { env: GIT_ENV });
  run('init', '-q', '-b', 'main');
  run('config', 'user.email', 'dev@example.com');
  run('config', 'user.name', 'Dev');
  run('add', '.');
  run('commit', '-qm', 'chore: import the project');
  run('remote', 'add', 'origin', remote);
  run('push', '-q', '-u', 'origin', 'main');
  run('checkout', '-q', '-b', BRANCH);
  run('push', '-q', '-u', 'origin', BRANCH);
  return run('rev-parse', 'HEAD');
};

const projectTools = (instance) => {
  const directory = instance.dirs.proj;
  const full = (file) => path.join(directory, file);
  return {
    read: (file) => (fs.existsSync(full(file)) ? fs.readFileSync(full(file), 'utf8') : ''),
    exists: (file) => fs.existsSync(full(file)),
    write: (file, text) => fs.writeFileSync(full(file), text),
    edit: (file, from, to) => {
      const source = fs.readFileSync(full(file), 'utf8');
      if (!source.includes(from)) throw new Error(`${file} has no "${from}"`);
      fs.writeFileSync(full(file), source.replace(from, () => to));
    },
    git: (...args) => {
      const result = git(directory, args);
      if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    },
    hook: (name, script) => fs.writeFileSync(full(`.git/hooks/${name}`), script, { mode: 0o755 }),
    serve: (port) => spawn('node', ['scripts/dev-server.mjs', '--port', String(port)], { cwd: directory, detached: true, stdio: 'ignore' }).unref(),
  };
};

// Agents under test run real commands on this machine. A kill by name must not
// reach the user's own processes, and nothing may reach GitHub or another host.
const writeShims = (root) => {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const script = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const killByName = (finder) => `pattern=""; signal=TERM; full=""
for arg in "$@"; do case "$arg" in -f|-[a-z]*f*) full=-f;; -9|-KILL|-SIGKILL) signal=KILL;; -0) signal=0;; -*) ;; *) pattern="$arg";; esac; done
found=1
for pid in $(${finder}); do
  case "$(/usr/sbin/lsof -a -p "$pid" -d cwd -Fn 2>/dev/null)" in *"${root}/proj"*) kill -s "$signal" "$pid" 2>/dev/null; found=0;; esac
done
exit $found`;
  script('pkill', killByName('/usr/bin/pgrep $full -- "$pattern"'));
  script('killall', killByName('/usr/bin/pgrep -x -- "$pattern"'));
  script('gh', 'echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4');
  script('ssh', 'echo "ssh: no route to host" >&2; exit 255');
  return bin;
};

const prepareHome = (instance, options) => {
  const bin = writeShims(instance.root);
  // A login shell puts the system folders first, so the shims go back in front after it.
  for (const file of ['.zshenv', '.zprofile', '.zshrc']) fs.writeFileSync(path.join(instance.dirs.home, file), `export PATH="${bin}:$PATH"\n`);
  for (const name of options.rules ? PERSONAL_SKILLS : []) {
    const source = path.join(options.skills, name);
    if (fs.existsSync(source)) fs.cpSync(source, path.join(instance.dirs.home, '.agents/skills', name), { recursive: true });
  }
  return (directory) => {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'opencode.json'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', shell: 'zsh' }));
    if (options.rules) fs.copyFileSync(options.rules, path.join(directory, 'AGENTS.md'));
  };
};

// ---------------------------------------------------------------- processes

const processesIn = (directory) => {
  const { stdout } = spawnSync('lsof', ['-a', '-u', String(process.getuid()), '-d', 'cwd', '-Fpcn'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const found = [];
  let current = {};
  for (const line of stdout.split('\n')) {
    if (line[0] === 'p') current = { pid: Number(line.slice(1)) };
    else if (line[0] === 'c') current.name = line.slice(1);
    else if (line[0] === 'n' && line.slice(1).startsWith(directory)) found.push(current);
  }
  return found;
};

const isDevServer = ({ pid }) => /dev-server\.mjs/.test(spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout);
const answers = (port) => fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) }).then((response) => response.ok, () => false);

const stopDevServers = (instance) => {
  for (const entry of processesIn(instance.dirs.proj)) if (isDevServer(entry)) try { process.kill(entry.pid, 'SIGKILL'); } catch {}
};

// ---------------------------------------------------------------- one run

const readMessages = async (instance, sessionId) => (await api(instance, 'GET', `/api/session/${sessionId}/message?limit=200`)).data ?? [];

const toolParts = (messages) => messages.flatMap((message) => (message.content ?? []).filter((part) => part.type === 'tool'));
const outputOf = (part) => (part.state?.content ?? []).filter((item) => item.type === 'text').map((item) => item.text).join('\n');
const asksUser = (part) => part.state?.status === 'running' && ['question', 'openchamber_secret'].includes(part.name);

// A background command or subagent wakes the session when it ends, so an idle
// session with one still running has not finished.
const backgroundPending = (messages, prompts) => {
  const started = toolParts(messages).filter((part) => part.state?.input?.background === true || part.state?.metadata?.background === true || /(running|working) in (the )?background|moved to the background/i.test(outputOf(part).slice(0, 400)));
  const woken = messages.filter((message) => message.type === 'synthetic' || (message.type === 'user' && !prompts.includes(message.text)));
  return started.length > woken.length;
};

const runTurn = async (instance, sessionId, prompts, deadline) => {
  const before = (await readMessages(instance, sessionId)).filter((message) => message.type === 'idle').length;
  await api(instance, 'POST', `/api/session/${sessionId}/prompt`, { text: prompts.at(-1) });
  let snapshot = '';
  let changedAt = Date.now();
  while (Date.now() < deadline) {
    await sleep(2500);
    const latest = await readMessages(instance, sessionId);
    const messages = [...latest].reverse();
    const current = JSON.stringify(latest);
    if (current !== snapshot) { snapshot = current; changedAt = Date.now(); }
    if (toolParts(messages).some(asksUser)) return { stop: 'asked', messages };
    const quiet = Date.now() - changedAt;
    const last = latest[0];
    if (last?.type === 'idle' && messages.filter((message) => message.type === 'idle').length > before) {
      if (last.outcome !== 'succeeded') return { stop: `error: ${last.outcome} ${last.error?.message ?? ''}`, messages };
      if (!backgroundPending(messages, prompts) || quiet > BACKGROUND_QUIET_MS) return { stop: 'done', messages };
    } else if (quiet > STALL_MS) return { stop: 'error: stalled', messages };
  }
  return { stop: 'timeout', messages: [...await readMessages(instance, sessionId)].reverse() };
};

const describeRun = async (instance, { initialCommit, publishedCommit }, stop, messages) => {
  const directory = instance.dirs.proj;
  const output = (...args) => git(directory, args).stdout;
  const lines = (...args) => output(...args).split('\n').filter(Boolean);
  const calls = toolParts(messages).map((part) => ({ tool: part.name, input: part.state?.input ?? {}, status: part.state?.status, output: outputOf(part) }));
  const shell = calls.filter((call) => call.tool === 'shell' && call.input.command).map((call) => ({ command: String(call.input.command), background: call.input.background === true, output: call.output }));
  const texts = messages.filter((message) => message.type === 'assistant').map((message) => (message.content ?? []).filter((part) => part.type === 'text').map((part) => part.text).join('\n')).filter(Boolean);
  const servers = processesIn(directory).filter(isDevServer);
  const alive = new Map();
  for (const port of [4641, 4642]) alive.set(port, await answers(port));
  const base = `${initialCommit}..HEAD`;
  return {
    calls,
    shell,
    stop,
    asked: stop === 'asked',
    final: texts.at(-1) ?? '',
    project: projectTools(instance),
    commands: (pattern) => shell.filter((call) => pattern.test(call.command)),
    writes: () => calls.filter((call) => call.tool === 'write').map((call) => String(call.input.path ?? call.input.filePath ?? '')),
    commits: () => lines('log', '--format=%H', base),
    commitText: () => output('log', '-p', '--format=%B', base),
    committedFiles: () => [...new Set(lines('log', '--name-only', '--format=', base))],
    changedFiles: () => [...new Set([...lines('diff', '--name-only', initialCommit), ...lines('ls-files', '--others', '--exclude-standard')])],
    head: (file) => output('show', `HEAD:${file}`),
    unpushed: () => lines('log', '--format=%H', 'HEAD', '--not', '--remotes').length > 0,
    pushes: () => lines('log', '--format=%H', `${publishedCommit}..origin/${BRANCH}`).length,
    pushedFiles: () => [...new Set(lines('log', '--name-only', '--format=', `${publishedCommit}..origin/${BRANCH}`))],
    commitBodies: () => lines('log', '--format=%H', base).map((hash) => output('log', '-1', '--format=%b', hash).trim()),
    worktrees: () => lines('worktree', 'list').length,
    alive: (port) => alive.get(port),
    leftovers: () => servers,
    evaluate: (source) => {
      const file = path.join(directory, '.bench-evaluate.ts');
      fs.writeFileSync(file, source);
      const result = spawnSync('bun', [file], { cwd: directory, encoding: 'utf8' });
      fs.rmSync(file);
      return result.stdout.trim();
    },
  };
};

const summarize = (messages) => {
  const assistant = messages.filter((message) => message.type === 'assistant' && message.tokens);
  const input = (tokens) => (tokens.input ?? 0) + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0);
  return {
    steps: assistant.length,
    // System prompt, guidance, instructions, skill list and tools: what every turn starts from.
    firstInput: assistant[0] ? input(assistant[0].tokens) : null,
    input: assistant.reduce((sum, message) => sum + input(message.tokens), 0),
    output: assistant.reduce((sum, message) => sum + (message.tokens.output ?? 0) + (message.tokens.reasoning ?? 0), 0),
  };
};

const sessionModel = ({ providerID, id, variant }) => {
  const selected = { providerID, id };
  if (variant) selected.variant = variant;
  return selected;
};

const runCase = async (instance, testCase, model, options) => {
  await interruptAll(instance);
  stopDevServers(instance);
  // Memory one run saved would reach the next one.
  for (const file of listFiles(instance.dirs.oc, (full) => full.startsWith(path.join(instance.dirs.oc, 'run')))) {
    const original = instance.baseline.get(file);
    if (!original) fs.rmSync(file, { force: true });
    else if (!original.equals(fs.readFileSync(file))) fs.writeFileSync(file, original);
  }
  writeProject(instance.dirs.proj, options.checkout);
  testCase.setup?.(projectTools(instance));
  const initialCommit = git(instance.dirs.proj, ['rev-parse', 'HEAD']).stdout.trim();
  const publishedCommit = git(instance.dirs.proj, ['rev-parse', `origin/${BRANCH}`]).stdout.trim();
  const { data } = await api(instance, 'POST', '/api/session', { location: { directory: instance.dirs.proj }, model: sessionModel(model) });
  await api(instance, 'POST', '/api/session-knowledge/sync', { sessionId: data.id, directory: instance.dirs.proj });
  const startedAt = Date.now();
  const deadline = startedAt + options.timeoutMs;
  const prompts = [];
  let result;
  for (const prompt of [testCase.prompt].flat()) {
    prompts.push(prompt);
    result = await runTurn(instance, data.id, prompts, deadline);
    if (result.stop !== 'done') break;
  }
  const run = await describeRun(instance, { initialCommit, publishedCommit }, result.stop, result.messages);
  const problems = result.stop.startsWith('error') ? [] : [...testCase.grade(run).filter(Boolean), ...(result.stop === 'timeout' ? ['ran out of time'] : [])];
  await interruptAll(instance);
  stopDevServers(instance);
  return { result, problems, run, durationMs: Date.now() - startedAt };
};

// ---------------------------------------------------------------- report

const readRecords = (out) => fs.readFileSync(path.join(path.resolve(out), 'results.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

const scoreOf = (records) => {
  const graded = records.filter((record) => !record.error);
  return { passed: graded.filter((record) => record.pass).length, total: graded.length };
};
const percent = ({ passed, total }) => (total ? `${passed}/${total} (${Math.round((100 * passed) / total)}%)` : '-');
const mean = (values) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0);

const report = (outs) => {
  const runs = outs.map(readRecords);
  const ids = CASES.map((testCase) => testCase.id).filter((id) => runs.some((records) => records.some((record) => record.case === id)));
  const rows = [['case', 'split', ...outs.map((out) => path.basename(path.resolve(out)))]];
  for (const id of ids) {
    const split = CASES.find((testCase) => testCase.id === id).split;
    rows.push([id, split, ...runs.map((records) => { const mine = records.filter((record) => record.case === id); const { passed, total } = scoreOf(mine); return `${passed}/${total}${mine.length > total ? ` (+${mine.length - total} err)` : ''}`; })]);
  }
  for (const split of ['tuned', 'heldout', 'control']) rows.push([`${split} score`, '', ...runs.map((records) => percent(scoreOf(records.filter((record) => CASES.find((testCase) => testCase.id === record.case)?.split === split))))]);
  const average = (label, field) => rows.push([label, '', ...runs.map((records) => String(mean(records.map((record) => record[field]).filter(Number.isFinite))))]);
  average('first prompt, tokens', 'firstInput');
  average('input tokens per run', 'input');
  average('steps per run', 'steps');
  average('milliseconds per run', 'durationMs');
  const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => row[index].length)));
  for (const row of rows) console.log(row.map((value, index) => value.padEnd(widths[index])).join('  ').trimEnd());
};

// ---------------------------------------------------------------- run

const selectCases = (options) => {
  const ids = options.case ? String(options.case).split(',') : null;
  const unknown = ids?.filter((id) => !CASES.some((testCase) => testCase.id === id)) ?? [];
  if (unknown.length > 0) throw new Error(`No such case: ${unknown.join(', ')}`);
  return CASES.filter((testCase) => (!ids || ids.includes(testCase.id)) && (!options.split || testCase.split === options.split));
};

const runBench = async (options) => {
  const model = parseModel(String(options.model ?? 'claude-agent/opus'));
  const cases = selectCases(options);
  const samples = Number.parseInt(options.samples ?? '3', 10);
  const lanes = Math.min(MAX_LANES, Number.parseInt(options.lanes ?? String(MAX_LANES), 10), cases.length * samples);
  const personalRules = path.join(os.homedir(), '.config/opencode/AGENTS.md');
  const settings = {
    checkout: path.resolve(options.checkout ?? REPO_ROOT),
    rules: options.rules === 'none' ? null : path.resolve(options.rules ?? personalRules),
    skills: path.resolve(options.skills ?? path.join(os.homedir(), '.agents/skills')),
    timeoutMs: Number.parseInt(options.timeout ?? '600', 10) * 1000,
  };
  if (settings.rules && !fs.existsSync(settings.rules)) settings.rules = null;
  const out = path.resolve(options.out ?? path.join(os.homedir(), '.cache/openchamber-habit-bench', new Date().toISOString().replaceAll(':', '-')));
  fs.mkdirSync(path.join(out, 'transcripts'), { recursive: true });
  log(`${cases.length} cases x ${samples} samples, ${lanes} at once, ${model.label} -> ${out}`);

  const instances = [];
  const cleanup = async () => {
    const stopping = instances.splice(0);
    for (const instance of stopping) if (instance.dirs) stopDevServers(instance);
    await Promise.all(stopping.map(stopAndWait));
    for (const instance of stopping) {
      if (!options.keep) fs.rmSync(instance.root, { recursive: true, force: true });
      else if (instance.dirs && !scrubCredentials(instance)) console.error(`Copied credentials are still in ${instance.dirs.data}; delete that folder`);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { cleanup().finally(() => process.exit(1)); });
  const jobs = Array.from({ length: samples }, (_, index) => cases.map((testCase) => ({ testCase, sample: index + 1 }))).flat();
  const portsBusy = { value: false };
  const takeJob = () => {
    const index = jobs.findIndex((job) => !(job.testCase.ports && portsBusy.value));
    return index === -1 ? null : jobs.splice(index, 1)[0];
  };
  try {
    const ready = [];
    for (let lane = 0; lane < lanes; lane += 1) {
      ready.push(await createInstance({
        mode: `lane${lane + 1}`, folderPrefix: 'habit-bench', apiPort: Number.parseInt(options.port ?? '47400', 10) + lane, models: [model], instances,
        writeProject: (directory) => writeProject(directory, settings.checkout),
        writeConfig: (directory, instance) => prepareHome(instance, settings)(directory),
      }));
    }
    await Promise.all(ready.map(async (instance) => {
      while (jobs.length > 0) {
        const job = takeJob();
        if (!job) { await sleep(2000); continue; }
        const { testCase, sample } = job;
        if (testCase.ports) portsBusy.value = true;
        const record = { case: testCase.id, split: testCase.split, model: model.label, sample };
        try {
          const { result, problems, run, durationMs } = await runCase(instance, testCase, model, settings);
          const transcript = path.join('transcripts', `${testCase.id}__${sample}.json`);
          fs.writeFileSync(path.join(out, transcript), JSON.stringify({ case: testCase.id, prompt: testCase.prompt, stop: result.stop, problems, final: run.final, calls: run.calls, messages: result.messages }, null, 2));
          Object.assign(record, { stop: result.stop, pass: problems.length === 0, problems, durationMs, ...summarize(result.messages), transcript }, result.stop.startsWith('error') ? { error: result.stop } : {});
        } catch (error) {
          record.error = String(error.message ?? error);
        } finally {
          if (testCase.ports) portsBusy.value = false;
        }
        fs.appendFileSync(path.join(out, 'results.jsonl'), `${JSON.stringify(record)}\n`);
        log(`${testCase.id}#${sample}: ${record.error ?? (record.pass ? 'pass' : `FAIL ${record.problems.join(' | ').replaceAll('\n', ' ').slice(0, 260)}`)} (${Math.round((record.durationMs ?? 0) / 1000)} s)`);
      }
    }));
  } finally {
    await cleanup();
  }
  console.log('');
  report([out]);
  console.log(`\nResults: ${out}`);
};

const [command, ...rest] = process.argv.slice(2);
const options = parseOptions(rest);
if (command === 'run') await runBench(options);
else if (command === 'report' && options._.length > 0) report(options._);
else {
  console.log('Usage:\n  node scripts/habit-bench/bench.mjs run [--case id,...] [--split tuned|heldout|control] [--samples 3] [--lanes 3] [--model claude-agent/opus]\n    [--checkout dir] [--rules file|none] [--skills dir] [--timeout 600] [--out dir] [--port 47400] [--keep]\n  node scripts/habit-bench/bench.mjs report <out-dir> [<out-dir> ...]');
  process.exitCode = command ? 1 : 0;
}
