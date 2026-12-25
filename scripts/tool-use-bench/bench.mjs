#!/usr/bin/env node
// Tool-use bench: does an agent reach OpenChamber's own tools when it should?
// Each model gets its own isolated OpenChamber server with two large stand-in
// MCP servers, so the Code Mode catalog is as crowded as in a real session.
// See README.md.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { api, createInstance, git, interruptAll, listFiles, log, parseModel, scrubCredentials, sleep, stopAndWait } from '../lib/bench-instance.mjs';

const BENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
const CASES = JSON.parse(fs.readFileSync(path.join(BENCH_DIR, 'cases.json'), 'utf8'));
const OPENCHAMBER_TOOL = /^openchamber(_|$)/;
const STALL_MS = 120_000;

// ---------------------------------------------------------------- arguments

const parseArgs = (argv) => {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const key = rest[index];
    if (!key.startsWith('--')) throw new Error(`Unexpected argument ${key}`);
    const value = rest[index + 1];
    if (value === undefined || value.startsWith('--')) options[key.slice(2)] = true;
    else { options[key.slice(2)] = value; index += 1; }
  }
  return { command, options };
};

// ---------------------------------------------------------------- instance

const writeProject = (directory) => {
  fs.mkdirSync(path.join(directory, 'src'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'README.md'), '# demo\n\nA tiny library that formats prices.\n\n## Usage\n\n```js\nimport { formatPrice } from "./src/index.js";\nformatPrice(1999); // "$19.99"\n```\n');
  fs.writeFileSync(path.join(directory, 'package.json'), `${JSON.stringify({ name: 'demo', type: 'module', scripts: { test: 'node --test' }, devDependencies: { typescript: '^5.4.0' } }, null, 2)}\n`);
  fs.writeFileSync(path.join(directory, 'src/index.js'), 'export function formatPrice(cents) {\n  return `$${(cents / 100).toFixed(2)}`;\n}\n');
  fs.writeFileSync(path.join(directory, 'src/index.test.js'), 'import test from "node:test";\nimport assert from "node:assert";\nimport { formatPrice } from "./index.js";\n\ntest("formats cents", () => {\n  assert.strictEqual(formatPrice(1999), "$19.99");\n});\n');
  const run = (...args) => git(directory, ['-c', 'user.email=bench@example.com', '-c', 'user.name=bench', ...args], { stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  run('add', '.');
  run('commit', '-qm', 'Initial commit');
  const head = git(directory, ['rev-parse', 'HEAD']);
  if (head.status !== 0) throw new Error(`git setup failed in ${directory}: ${head.stderr}`);
  return head.stdout.trim();
};

const writeOpenCodeConfig = (directory) => {
  const fake = path.join(BENCH_DIR, 'fake-mcp.mjs');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    mcp: {
      cloud: { type: 'local', command: ['node', fake, '3000', 'cloud'] },
      tracker: { type: 'local', command: ['node', fake, '60', 'tracker'] },
    },
  }, null, 2));
};

// ---------------------------------------------------------------- one run

// Each run starts from the same state: no memory, todos or schedules the
// previous run saved, and a clean checkout with no extra worktrees or branches.
const resetState = async (instance) => {
  await interruptAll(instance);
  // The scheduler keeps tasks in a project file it also writes at startup, so
  // tasks go through its API rather than a file restore.
  const { tasks = [] } = await api(instance, 'GET', `/api/projects/${encodeURIComponent(instance.projectId)}/scheduled-tasks`);
  for (const task of tasks) await api(instance, 'DELETE', `/api/projects/${encodeURIComponent(instance.projectId)}/scheduled-tasks/${encodeURIComponent(task.id)}`);
  const runDirectory = path.join(instance.dirs.oc, 'run');
  for (const file of listFiles(instance.dirs.oc, (full) => full.startsWith(runDirectory))) {
    const original = instance.baseline.get(file);
    if (!original) fs.rmSync(file, { force: true });
    else if (!original.equals(fs.readFileSync(file))) fs.writeFileSync(file, original);
  }
  const run = (...args) => git(instance.dirs.proj, args);
  const worktrees = run('worktree', 'list', '--porcelain').stdout.split('\n')
    .filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length))
    .filter((worktree) => worktree !== instance.dirs.proj);
  for (const worktree of worktrees) run('worktree', 'remove', '--force', worktree);
  run('worktree', 'prune');
  // To the initial commit, so a commit an agent made on main does not carry over.
  run('checkout', '-q', '-f', 'main');
  if (run('reset', '-q', '--hard', instance.initialCommit).status !== 0) throw new Error(`${instance.mode}: could not reset the demo project`);
  run('clean', '-qfdx');
  for (const branch of run('for-each-ref', '--format=%(refname:short)', 'refs/heads').stdout.split('\n').filter(Boolean)) {
    if (branch !== 'main') run('branch', '-q', '-D', branch);
  }
};

// A question, a page waiting for an answer, or a secret request.
const waitsForUser = (part) => {
  if (part.type !== 'tool' || part.state?.status !== 'running') return false;
  if (part.name === 'question' || part.name === 'openchamber_secret') return true;
  if (part.name !== 'openchamber_render') return false;
  const input = part.state?.input ?? {};
  return input.awaitAnswer === true || input.parameters?.awaitAnswer === true;
};

const readMessages = async (instance, sessionId) => (await api(instance, 'GET', `/api/session/${sessionId}/message?limit=200`)).data ?? [];

// A case that hands work to an existing session gets it once per instance,
// idle and titled as the prompt names it.
const ensureOtherSession = async (instance, title) => {
  instance.otherSessions ??= new Map();
  if (instance.otherSessions.has(title)) return;
  const created = await api(instance, 'POST', '/api/session', { title, location: { directory: instance.dirs.proj } });
  instance.otherSessions.set(title, created.data.id);
};

const runOnce = async (instance, testCase, model, timeoutMs) => {
  await resetState(instance);
  if (testCase.otherSession) await ensureOtherSession(instance, testCase.otherSession);
  const created = await api(instance, 'POST', '/api/session', {
    title: `bench ${testCase.id}`,
    location: { directory: instance.dirs.proj },
    model: { providerID: model.providerID, id: model.id, ...(model.variant ? { variant: model.variant } : {}) },
  });
  const sessionId = created.data.id;
  // Without the sync the session has none of the guidance a real session gets.
  await api(instance, 'POST', '/api/session-knowledge/sync', { sessionId, directory: instance.dirs.proj });
  const startedAt = Date.now();
  await api(instance, 'POST', `/api/session/${sessionId}/prompt`, { text: testCase.prompt });

  let messages = [];
  let stop = 'timeout';
  let snapshot = '';
  let changedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    await sleep(3000);
    messages = await readMessages(instance, sessionId);
    const latest = messages[0];
    if (latest?.type === 'idle') {
      stop = latest.outcome === 'succeeded' ? 'done' : `idle:${latest.outcome}${latest.error ? `:${latest.error.message}` : ''}`;
      break;
    }
    // An agent that asks the user something has ended its turn as far as the
    // bench goes: nobody answers, and its calls so far are what gets graded.
    if (messages.some((message) => message.content?.some(waitsForUser))) {
      stop = 'asked';
      break;
    }
    // A provider stream that goes silent (seen with a tool call stuck in
    // "streaming") says nothing about the tools; such a run is left out.
    const current = JSON.stringify(messages);
    if (current !== snapshot) { snapshot = current; changedAt = Date.now(); }
    else if (Date.now() - changedAt > STALL_MS) { stop = 'stalled'; break; }
  }
  // Sessions the agent dispatched keep working otherwise, on the bench's bill.
  await interruptAll(instance);
  return { sessionId, stop, durationMs: Date.now() - startedAt, messages: [...messages].reverse() };
};

// ---------------------------------------------------------------- grading

const parseResult = (part) => {
  const text = part.state?.content?.find((item) => item.type === 'text')?.text;
  if (!text) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
};

// Behind Code Mode most of our tools sit in the `openchamber` namespace, so a
// call names `openchamber.web`; cases name the ids (`openchamber_web`).
const canonicalTool = (tool) => String(tool ?? '').replaceAll('.', '_');

/** Every tool call of the run, with Code Mode's inner calls unpacked. */
const collectCalls = (messages) => {
  const calls = [];
  for (const message of messages) {
    for (const part of message.content ?? []) {
      if (part.type !== 'tool') continue;
      if (part.name === 'execute') {
        const inner = part.state?.metadata?.toolCalls ?? [];
        calls.push({ tool: 'execute', status: part.state?.status, code: part.state?.input?.code, innerCount: inner.length });
        for (const call of inner) calls.push({ tool: canonicalTool(call.tool), input: call.input ?? {}, status: call.status, viaExecute: true });
        continue;
      }
      const result = parseResult(part);
      calls.push({ tool: part.name, input: part.state?.input ?? {}, status: part.state?.status, ...(result && typeof result.ok === 'boolean' ? { ok: result.ok } : {}) });
    }
  }
  return calls;
};

// Models also send an object input as JSON text, and the plugin parses it.
const asObject = (value) => {
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return value;
  try { return JSON.parse(value); } catch { return value; }
};
const readPath = (object, dotted) => dotted.split('.').reduce((value, key) => (value == null ? undefined : asObject(value)[key]), object);

const argMatches = (actual, expected) => {
  if (typeof expected === 'string' && expected.startsWith('~')) return typeof actual === 'string' && actual.toLowerCase().includes(expected.slice(1).toLowerCase());
  return actual === expected;
};

// Models send inputs inside `parameters` or beside `action`, and the plugin
// accepts both, so a check reads either.
const callMatches = (call, expected) => {
  if (expected.toolIncludes) return call.tool?.includes(expected.toolIncludes);
  if (call.tool !== expected.tool) return false;
  const action = String(call.input?.action ?? '');
  // A tool with one action (notify) takes a call without `action`; the plugin's answer says whether it went through.
  const actionMatches = action === '' ? call.ok !== false : action.startsWith(expected.action) || expected.action.endsWith(`.${action}`);
  if (expected.action && !actionMatches) return false;
  const parameters = { ...call.input, ...(typeof call.input?.parameters === 'object' ? call.input.parameters : {}) };
  return Object.entries(expected.args ?? {}).every(([key, value]) => argMatches(readPath(parameters, key), value));
};

const grade = (testCase, calls) => {
  const ours = calls.filter((call) => OPENCHAMBER_TOOL.test(call.tool ?? ''));
  if (testCase.expect.noOpenChamberCalls) return { pass: ours.length === 0, missing: [] };
  const missing = testCase.expect.calls.filter((expected) => !calls.some((call) => callMatches(call, expected)));
  return { pass: missing.length === 0, missing };
};

const summarizeRun = (messages) => {
  const assistant = messages.filter((message) => message.type === 'assistant');
  const total = assistant.reduce((sum, message) => ({
    input: sum.input + (message.tokens?.input ?? 0) + (message.tokens?.cache?.read ?? 0) + (message.tokens?.cache?.write ?? 0),
    output: sum.output + (message.tokens?.output ?? 0) + (message.tokens?.reasoning ?? 0),
    cost: sum.cost + (message.cost ?? 0),
  }), { input: 0, output: 0, cost: 0 });
  const first = assistant[0]?.tokens;
  return {
    steps: assistant.length,
    // The first request's prompt: system prompt, guidance and the tool list, the cost every turn starts from.
    firstInput: first ? (first.input ?? 0) + (first.cache?.read ?? 0) + (first.cache?.write ?? 0) : null,
    ...total,
    finalText: assistant.at(-1)?.content?.filter((part) => part.type === 'text').map((part) => part.text).join('\n') ?? '',
  };
};

// A run the provider broke says nothing about the tools: an empty call list
// would pass a control case and fail every other one. It counts as an error.
const runError = (stop) => {
  if (stop === 'stalled') return { error: 'stalled: the provider stream went silent' };
  if (stop.startsWith('idle:')) return { error: stop };
  return {};
};

// ---------------------------------------------------------------- commands

const run = async (options) => {
  if (!options.models) throw new Error('--models provider/model[#variant],... is required');
  const models = String(options.models).split(',').map(parseModel);
  // OpenChamber puts its tools behind Code Mode with no setting for it; the
  // label stays in results so runs from before compare in one report.
  const modes = ['codemode'];
  const caseIds = options.case ? new Set(String(options.case).split(',')) : null;
  const cases = CASES.filter((testCase) => !caseIds || caseIds.has(testCase.id));
  if (cases.length === 0) throw new Error('No case matches --case');
  const samples = Number.parseInt(options.samples ?? '2', 10);
  const timeoutMs = Number.parseInt(options.timeout ?? '300', 10) * 1000;
  const out = path.resolve(options.out ?? path.join(os.homedir(), '.cache/openchamber-tool-use-bench', new Date().toISOString().replaceAll(':', '-')));
  fs.mkdirSync(path.join(out, 'transcripts'), { recursive: true });
  const resultsFile = path.join(out, 'results.jsonl');
  const basePort = Number.parseInt(options.port ?? '47300', 10);
  log(`${cases.length} cases x ${models.length} models x ${modes.length} modes x ${samples} samples -> ${out}`);

  const instances = [];
  // One cleanup for every ending: done, failed or interrupted. A kept folder
  // still loses its copied credentials.
  const cleanup = async () => {
    const stopping = instances.splice(0);
    await Promise.all(stopping.map(stopAndWait));
    for (const instance of stopping) {
      if (!options.keep) fs.rmSync(instance.root, { recursive: true, force: true });
      else if (instance.dirs && !scrubCredentials(instance)) console.error(`Copied credentials are still in ${instance.dirs.data}; delete that folder`);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { cleanup().finally(() => process.exit(1)); });
  try {
    // Instances start one after another: each dev start rebuilds the built-in
    // extensions inside the repository, and two at once collide there.
    const lanes = models.flatMap((model) => modes.map((mode) => ({ model, mode })));
    for (const [index, lane] of lanes.entries()) {
      lane.instance = await createInstance({ mode: lane.mode, apiPort: basePort + index, models: [lane.model], instances, writeProject, writeConfig: writeOpenCodeConfig });
    }
    // One instance per model and mode, all side by side; runs inside an
    // instance go one at a time, because memory and todos one run saves would
    // show in the next.
    await Promise.all(lanes.map(async ({ model, mode, instance }) => {
      for (const testCase of cases) {
        for (let sample = 1; sample <= samples; sample += 1) {
          let record;
          try {
            const result = await runOnce(instance, testCase, model, timeoutMs);
            const calls = collectCalls(result.messages);
            const graded = grade(testCase, calls);
            const transcript = path.join(out, 'transcripts', `${mode}__${model.label.replaceAll('/', '_')}__${testCase.id}__${sample}.json`);
            fs.writeFileSync(transcript, JSON.stringify({ case: testCase, mode, model: model.label, ...result, calls }, null, 2));
            record = { mode, model: model.label, case: testCase.id, kind: testCase.kind, sample, stop: result.stop, durationMs: result.durationMs, ...graded, calls: calls.map(({ tool, input, status, ok, viaExecute }) => ({ tool, action: input?.action, status, ok, viaExecute })), ...summarizeRun(result.messages), transcript, ...runError(result.stop) };
          } catch (error) {
            record = { mode, model: model.label, case: testCase.id, kind: testCase.kind, sample, error: String(error.message ?? error) };
          }
          fs.appendFileSync(resultsFile, `${JSON.stringify(record)}\n`);
          log(`${mode} ${model.label} ${testCase.id}#${sample}: ${record.error ? `error ${record.error}` : `${record.pass ? 'pass' : 'FAIL'} (${record.stop}, ${record.steps} steps, first prompt ${record.firstInput} tokens)`}`);
        }
      }
    }));
  } finally {
    await cleanup();
  }
  report(out);
  console.log(`\nResults: ${resultsFile}`);
};

const report = (directory) => {
  const out = path.resolve(directory);
  const records = fs.readFileSync(path.join(out, 'results.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const columns = [...new Set(records.map((record) => `${record.mode} ${record.model}`))];
  const cases = [...new Set(records.map((record) => record.case))];
  const cell = (caseId, column) => {
    const runs = records.filter((record) => record.case === caseId && `${record.mode} ${record.model}` === column);
    const graded = runs.filter((record) => !record.error);
    const errors = runs.length - graded.length;
    return `${graded.filter((record) => record.pass).length}/${graded.length}${errors ? ` (+${errors} err)` : ''}`;
  };
  const rows = [['case', ...columns], ...cases.map((caseId) => [caseId, ...columns.map((column) => cell(caseId, column))])];
  const average = (values) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : '-');
  const graded = (column) => records.filter((record) => !record.error && `${record.mode} ${record.model}` === column);
  rows.push(['first prompt, tokens', ...columns.map((column) => String(average(graded(column).map((record) => record.firstInput).filter(Number.isFinite))))]);
  rows.push(['steps per run', ...columns.map((column) => String(average(graded(column).map((record) => record.steps))))]);
  rows.push(['input tokens per run', ...columns.map((column) => String(average(graded(column).map((record) => record.input))))]);
  const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => String(row[index]).length)));
  for (const row of rows) console.log(row.map((value, index) => String(value).padEnd(widths[index])).join('  '));
};

// Grades the saved transcripts again with the current cases and grader, so a
// grading fix needs no new model calls.
const regrade = (out) => {
  const resultsFile = path.join(path.resolve(out), 'results.jsonl');
  const cases = new Map(CASES.map((testCase) => [testCase.id, testCase]));
  const records = fs.readFileSync(resultsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).map((record) => {
    if (!record.transcript || !fs.existsSync(record.transcript)) return record;
    const { calls } = JSON.parse(fs.readFileSync(record.transcript, 'utf8'));
    return { ...record, ...grade(cases.get(record.case), calls) };
  });
  fs.copyFileSync(resultsFile, `${resultsFile}.before-regrade`);
  fs.writeFileSync(resultsFile, records.map((record) => `${JSON.stringify(record)}\n`).join(''));
  report(out);
};

const command = process.argv[2];
if (command === 'run') await run(parseArgs(process.argv.slice(2)).options);
else if (command === 'report' && process.argv[3]) report(process.argv[3]);
else if (command === 'regrade' && process.argv[3]) regrade(process.argv[3]);
else {
  console.log('Usage:\n  node scripts/tool-use-bench/bench.mjs run --models provider/model[#variant],... [--case id,...] [--samples 2] [--timeout 300] [--out dir] [--port 47300] [--keep]\n  node scripts/tool-use-bench/bench.mjs report <out-dir>\n  node scripts/tool-use-bench/bench.mjs regrade <out-dir>');
  process.exitCode = command ? 1 : 0;
}
