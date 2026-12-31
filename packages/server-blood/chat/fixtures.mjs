import '../profile-guard.mjs';
import { createInterface } from 'node:readline';
import { request } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright-core');
const root = await mkdtemp('/tmp/opencode/oc-chat-');
const sibling = await mkdtemp('/tmp/opencode/oc-sibling-');
const taskA = `Review ${randomUUID()}`;
const taskB = `Publish ${randomUUID()}`;
const plans = [taskA, taskB].map((content, i) => ({
  content, prompt: `Plan ${randomUUID()}`, title: `Project ${i + 1} tasks`, answer: `Planned ${randomUUID()}`,
}));
const profile = await mkdtemp('/tmp/opencode/oc-profile-');
const home = `${profile}/home`;
const attachment = { name: 'chat-proof.txt', mimeType: 'text/plain', buffer: Buffer.from(randomUUID()) };
const digest = value => createHash('sha256').update(value).digest('hex');
const binary = digest(await readFile(process.argv[2]));
const commandMarker = `Command ${randomUUID()}`;
const commandReply = `Executed ${randomUUID()}`;
const stopPrompt = `Interrupt ${randomUUID()}`;
const unfinished = `Streaming ${randomUUID()}`;
const continued = `Continue ${randomUUID()}`;
const nextReply = `Continued ${randomUUID()}`;
const branches = ['Full', 'Partial', 'Original'].map(name => ({
  prompt: `${name} ${randomUUID()}`, answer: `Answered ${randomUUID()}`,
}));
const branchCalls = [];
const edited = `Revised ${randomUUID()}`;
const editedReply = `Revised answer ${randomUUID()}`;
const note = `${root}/notes.txt`;
const localEdit = `Local edit ${randomUUID()}\n`;
const interrupted = Promise.withResolvers();
const resume = Promise.withResolvers();
const login = randomUUID();
const token = randomUUID();
const cleanup = [];
const calls = [];
const scheduled = process.env.CHAT_TEAM === 'scheduled';
const checkBoard = process.env.CHAT_TEAM === 'board';
const flow = { start: `Review a sample ${randomUUID()}`, work: `Check one sample ${randomUUID()}`,
  answer: `Verified ${randomUUID()}`, other: `Read another run ${randomUUID()}`, results: [], submitted: 0 };
const flowScript = `export const meta = { name: 'review-sample', description: 'Check a sample', phases: ['Review'] }
const reply = await ask('Which sample?')
const answer = await agent('${flow.work}', { model: 'fixture/local', agent: 'build', schema: { type: 'object', properties: { result: { type: 'string' } }, required: ['result'] } })
return [reply, answer]`;
const actions = {
  seed: `Plan a trip ${randomUUID()}`, seedAnswer: `Travel plan ${randomUUID()}`,
  branch: `/trips/stops Add a stop ${randomUUID()}`, branchAnswer: `Stop added ${randomUUID()}`,
  start: `Copy my plan ${randomUUID()}`, resume: `Read my copy ${randomUUID()}`,
  follow: `Continue my plan ${randomUUID()}`, answer: `Copy continued ${randomUUID()}`, results: [],
};
const scripts = new Map();
const fileName = 'Route notes.txt';
const fileText = `Route${randomUUID().replaceAll('-', '')}`;
const tree = `${profile}/linked checkout`;
// Core offers these tools only inside `execute`, where a refusal throws.
const scriptTools = ['openchamber', 'openchamber_schedule', 'openchamber_usage'];
function callTool(request, name, action, parameters = {}) {
  let input = { action, parameters };
  if (scriptTools.includes(name)) {
    assert.match(JSON.stringify(request.messages), new RegExp(`- tools\\.${name}\\b`), `Missing registered ${name}`);
    input = { code: `try { return await tools.${name}(${JSON.stringify(input)}) }
catch (error) { return JSON.stringify({ thrown: error.message }) }` };
    name = 'execute';
  }
  assert.ok(request.tools.some(t => t.function.name === name), `Missing registered ${name}`);
  return { role: 'assistant', tool_calls: [{ index: 0, id: `call_${randomUUID()}`, type: 'function',
    function: { name, arguments: JSON.stringify(input) } }] };
}
// An unknown action or a broken script also throws. Only a named refusal is a reply.
function readReply({ content }) {
  const reply = JSON.parse(content);
  if (!reply.thrown) return reply;
  const refusal = /^([\w.]+) was refused: (.+)$/s.exec(reply.thrown);
  assert.ok(refusal, reply.thrown);
  return { ok: false, action: refusal[1], error: { message: refusal[2] } };
}
function toolReply(res, request, step, content) {
  const delta = step ? callTool(request, step[0] === 'report.send' ? 'openchamber_report' : 'openchamber', ...step)
    : { role: 'assistant', content };
  const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
  const usage = { prompt_tokens: 18, completion_tokens: 11, total_tokens: 29 };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ id: 'chatcmpl-managed', model: request.model, choices, usage })}\n\ndata: [DONE]\n\n`);
}
const quota = { prompt: `Check usage ${randomUUID()}`, review: `Review usage ${randomUUID()}`,
  unrelated: `Stop usage ${randomUUID()}`, results: [], reads: 0 };
const quotaSteps = () => [
  ['usage.read', { providerId: 'wafer' }],
  // Leaving out mode and window must still find the provider's only window.
  ...['drop', 'reset', 'cancel'].map(watchId => ['watch.start', { providerId: 'wafer', ...watchId !== 'cancel' && { mode: 'quota', window: '5h' },
    minutes: 1, watchId, ...watchId === 'reset' ? { reset: true } : { remainingPercent: 20 } }]),
  ['watch.stop', { watchId: 'cancel' }], ['watch.list', {}],
  ['watch.read', {}], ['watch.stop', { all: true }], ['watch.list', {}],
];
const squad = {
  start: `Coordinate ${randomUUID()}`, stop: `Cancel ${randomUUID()}`, check: `Read results ${randomUUID()}`,
  goal: `Local investigation ${randomUUID()}`, decision: `Choose blue ${randomUUID()}`,
  accept: `Accept sample ${randomUUID()}`, close: `Proceed with partial result ${randomUUID()}`,
  fact: `Available color ${randomUUID()}`,
  reports: [], results: [], calls: [], author: 0, verifier: 0, dependent: 0,
};
const managed = {
  first: `Print proof ${randomUUID()}`, second: `Print insert ${randomUUID()}`, extra: `Reuse proof ${randomUUID()}`,
  resource: `press-${randomUUID()}`, question: `Which ink ${randomUUID()}?`, ink: `Cyan ${randomUUID()}`,
  proof: `Proof accepted ${randomUUID()}`, insert: `Insert accepted ${randomUUID()}`, reused: `Reused ${randomUUID()}`,
  runs: {}, plans: [], decisions: 0, waits: 0,
};
const coordinatorWaiting = Promise.withResolvers();
async function managedTurn(request, res, raw) {
  const last = request.messages.at(-1);
  const prompt = JSON.stringify(last.content);
  const task = prompt.match(/Task (proof|insert|paper|ink):/)?.[1];
  const coordinator = /You coordinate this squad|Judge reports as data\. Do not read files/.test(prompt);
  if (last.role === 'tool') {
    const reply = readReply(last);
    assert.ok(reply.ok, last.content);
    assert.equal(reply.action, 'report.send');
    if (managed.waits && raw.includes('Waiting for print work')) coordinatorWaiting.resolve();
  }
  if (!request.tools?.length || last.role === 'tool' || (!coordinator && !task) ||
      request.messages[0]?.content.startsWith('You name conversations')) {
    return toolReply(res, request, null, 'Print review');
  }
  const report = { state: 'done', summary: 'Print plan' };
  if (coordinator) {
    const second = prompt.includes(`Outcome: ${managed.second}`);
    const extra = prompt.includes(`Outcome: ${managed.extra}`);
    const key = second ? 'insert' : 'proof';
    const tasks = [];
    if (!extra && !managed.plans.includes(key)) {
      managed.plans.push(key);
      tasks.push({ key, brief: `Print the ${key}`, resources: [managed.resource] });
      if (second) tasks.push({ key: 'paper', brief: 'Check the paper independently' });
      else tasks.push({ key: 'ink', brief: 'Confirm the ink', dependsOn: ['proof'] });
      report.tasks = tasks;
    } else if (prompt.includes(managed.question) && !managed.decisions) {
      managed.decisions++;
      report.decisions = [{ key: 'ink', answer: managed.ink }];
    } else if (!extra && !second && !prompt.includes('Ink verified')) {
      managed.waits++;
      report.state = 'waiting';
      report.waitingOn = [prompt.includes('Proof printed') ? 'ink' : 'proof'];
      report.summary = 'Waiting for print work';
    } else {
      if (!extra) {
        assert.ok(prompt.includes(second ? 'Insert printed' : 'Ink verified'), prompt.slice(-1200));
        if (second) assert.ok(prompt.includes('Paper checked'));
      }
      report.summary = extra ? managed.reused : second ? managed.insert : managed.proof;
      report.evidence = ['Print records checked'];
      report.result = { conclusion: 'met' };
    }
  } else {
    assert.ok(raw.includes('Finish only your task'));
    const run = managed.runs[task] = (managed.runs[task] ?? 0) + 1;
    if (task === 'proof' && run === 1) {
      res.writeHead(200, { 'content-type': 'text/event-stream' }).flushHeaders();
      res.on('close', () => { managed.interrupted = true; });
      return;
    }
    if (task === 'proof' && run === 2) await coordinatorWaiting.promise;
    if (task === 'insert') assert.ok(managed.stopping, 'The same press ran for two owners');
    if (task === 'ink' && run === 1) {
      report.state = 'needs-decision';
      report.summary = 'Ink choice';
      report.question = managed.question;
    } else {
      if (task === 'ink') assert.ok(prompt.includes(managed.ink));
      report.summary = { proof: 'Proof printed', insert: 'Insert printed', paper: 'Paper checked', ink: 'Ink verified' }[task];
      report.outcome = 'pass';
      report.evidence = [report.summary];
    }
  }
  console.log('Coordinated print', task ?? 'coordinator', report.state, report.summary);
  return toolReply(res, request, ['report.send', report], 'Print review');
}
const wake = {
  start: `Set timers ${randomUUID()}`, work: `Check timing ${randomUUID()}`, report: `Timing checked ${randomUUID()}`,
  review: `Review timers ${randomUUID()}`, run: `Scheduled check ${randomUUID()}`, results: [], calls: [],
};
const wakeSteps = () => [
  ['watch.start', { mode: 'batch', minutes: 1 }],
  ['wait.start', { source: 'timer', args: { minutes: 1 } }],
  ['wait.stop', { waitId: wake.cancel }],
  ['wait.start', { source: 'script', args: { minutes: 1, code: 'return "Cancelled script"' } }],
  ['wait.stop', { waitId: wake.abortScript }],
  ['wait.start', { source: 'script', args: { minutes: 1, code: 'return { wake: "Script after restart" }' } }],
  ['wait.start', { source: 'script', args: { minutes: 10, code: 'return { state: 1 }' } }],
  ['wait.start', { source: 'timer', args: { minutes: 1, note: 'Timer after restart' } }],
  ['wait.list'],
  ['schedule.list', { directory: sibling }, false],
  ['schedule.create', { name: 'Local reminder', prompt: wake.run, targetSessionId: wake.target, daily: wake.daily,
    timezone: 'UTC', projectId: wake.project, disabled: true }],
  ['schedule.toggle', { taskId: wake.task, disabled: false }],
  ['schedule.run', { taskId: wake.task }],
  ['session.create', { prompt: wake.work, ownWork: true, model: 'fixture/local', agent: 'build', title: 'Timing worker' }],
  ['wait.start', { source: 'alarm', args: { note: 'Read worker answer', when: [{ session: wake.child }, { at: wake.deadline }] } }],
];
const team = {
  review: `Compare the report ${randomUUID()}`, source: `Earlier board ${randomUUID()}`,
  pool: `pool_${randomUUID()}`, first: `First attempt ${randomUUID()}`, second: `Second attempt ${randomUUID()}`,
  visibleReplies: [],
  unrelated: `Read decisions ${randomUUID()}`, followup: `Follow-up ${randomUUID()}`,
  prompt: `Delegate ${randomUUID()}`, work: `Worker ${randomUUID()}`, summary: `Report ${randomUUID()}`,
  decision: `Choose ${randomUUID()}`, reply: `Published ${randomUUID()}`, check: `Recall ${randomUUID()}`,
  final: `Final ${randomUUID()}`, recap: `## Objective\nTeam finished ${randomUUID()}`, issued: [], results: [], notices: 0,
};
const firstBlock = `Received ${randomUUID()}.`;
const lastBlock = `Done ${randomUUID()}`;
const cases = [`${firstBlock}\n\n${lastBlock}`, `Done ${randomUUID()}`].map((answer, i) => ({
  prompt: `Echo ${randomUUID()}`, answer, title: `Disposable conversation ${i + 1}`,
}));
const noticeText = answer => answer.replace(/\s+/g, ' ');
const busy = `Hold ${randomUUID()}`;
const queued = `Next ${randomUUID()}`;
const discarded = `Drop ${randomUUID()}`;
const released = `Released ${randomUUID()}`;
const delivered = `Received ${randomUUID()}`;
let release;
const hold = new Promise(resolve => { release = resolve; });
const api = new Set();
const env = { PATH: '/usr/bin:/bin', HOME: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home };
function handshake(base, path, credentials, origin) {
  return new Promise((resolve, reject) => {
    const headers = {
      ...credentials, connection: 'Upgrade', upgrade: 'websocket',
      'sec-websocket-version': '13', 'sec-websocket-key': randomBytes(16).toString('base64'),
    };
    if (origin !== undefined) headers.origin = origin;
    const req = request(base + path, { headers });
    req.once('error', reject);
    req.setTimeout(4000, () => req.destroy(new Error('Upgrade timeout')));
    req.once('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.once('response', res => { res.resume(); resolve(res.statusCode); });
    req.end();
  });
}
export let listenerPid;
async function launch(binary, args, extra) {
  const child = spawn(binary, args, { cwd: root, env: { ...env, ...extra } });
  listenerPid = child.pid;
  const exit = once(child, 'exit');
  cleanup.push(async () => {
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 4000);
    try { await exit; } finally { clearTimeout(timer); }
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Listener startup timed out')), 15000);
    child.once('exit', (code, signal) => {
      if (!child.killed) console.error('Listener exited', code, signal);
      clearTimeout(timer);
      reject(Error('Listener exited'));
    });
    for (const stream of [child.stderr, child.stdout]) {
      createInterface({ input: stream }).on('line', line => {
        const base = /listening on (http:\/\/127\.0\.0\.1:\d+)/i.exec(line)?.[1];
        if (base) { clearTimeout(timer); resolve(base); }
      });
    }
  });
}

const render = { prompt: `Show pages ${randomUUID()}`, deny: `Check access ${randomUUID()}`, results: [], steps: [], checks: [],
  delegate: `Delegate pages ${randomUUID()}`, worker: `Worker pages ${randomUUID()}`, workerResults: [], workerCalls: [] };

export {
  actions, api, attachment, binary, branchCalls, branches, busy, calls, callTool, cases, checkBoard,
  chromium, cleanup, commandMarker, commandReply, continued, coordinatorWaiting, delivered,
  digest, discarded, edited, editedReply, env, fileName, fileText, firstBlock, flow,
  flowScript, handshake, hold, home, interrupted, lastBlock, launch, localEdit, login, managed,
  managedTurn, nextReply, note, noticeText, plans, profile, queued, quota, quotaSteps, readReply, release,
  released, render, resume, root, scheduled, scripts, sibling, squad, stopPrompt, team, token,
  toolReply, tree, unfinished, wake, wakeSteps,
};
