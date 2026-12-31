import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, server] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const current = await import(pathToFileURL(require.resolve('@openchamber/web/server/lib/workflows/sandbox.js')).href);
const previous = await import(pathToFileURL(resolve(server, 'lib/workflows/sandbox.js')).href);
const runId = 'worker-consumer';
const body = `const id = step("id", () => args.id);
const post = await reply("done");
const answer = await ask("go?");
return [post.url, await agent(id + answer.note)];`;
assert.equal(current.workflowProgram(body), previous.workflowProgram(body));

async function cross(start, resume) {
  const calls = [];
  let parked;
  const ready = new Promise(resolve => { parked = resolve; });
  const session = start.runWorkflowSandbox({
    runId, body, args: { id: 'value ' }, steps: {},
    onStep: ({ key, result }) => calls.push([key, result]),
    onReply: async call => { calls.push(call); return { url: 'local' }; },
    onAsk: call => {
      calls.push(call);
      parked();
      return new Promise(() => {});
    },
  });
  const timer = setTimeout(session.terminate, 10000);
  try {
    await Promise.race([ready, session.result]);
    assert.equal(await session.suspend(), true);
    const snapshot = await session.result;
    assert.equal(snapshot.kind, 'suspended');
    assert.ok(snapshot.state instanceof Uint8Array);
    const next = resume.runWorkflowSandbox({
      runId, body: 'throw new Error("replayed")', steps: {}, snapshot: snapshot.state,
      onAsk: async call => { calls.push(call); return { choice: null, note: 'yes' }; },
      onAgent: async call => { calls.push(call); return call.prompt; },
    });
    const result = await next.result;
    assert.deepEqual(result, { kind: 'done', value: ['local', 'value yes'] });
    assert.equal(await next.suspend(), false);
    return calls;
  } finally {
    clearTimeout(timer);
    session.terminate();
  }
}

async function exercise({ runWorkflowSandbox }) {
  const run = (body, options) => runWorkflowSandbox({ runId, body, steps: {}, ...options });
  const failure = new Error('client callback');
  await assert.rejects(run("return agent('work')", { onAgent: () => { throw failure; } }).result, e => e === failure);
  const stopped = run("return ask('wait')", {});
  stopped.terminate();
  await assert.rejects(stopped.result, e => e.stopped === true);
  const reused = [];
  const key = 'step-a7937b64b8caa58f03721bb6-1';
  const hit = await run('return step("first", () => 0)', {
    steps: { [key]: 25 }, onStepReused: value => reused.push(value),
  }).result;
  assert.deepEqual(hit, { kind: 'done', value: 25 });
  assert.deepEqual(reused, [key]);
  const messages = [];
  const fallback = await run('return 12', {
    snapshot: Uint8Array.of(0), onSnapshotRejected: value => messages.push(value),
  }).result;
  assert.equal(messages.length, 1);
  assert.deepEqual(fallback, { kind: 'done', value: 12 });
  await run('\nthrow new Error("failure")', {}).result.catch(error => messages.push(error.message));
  assert.equal(messages.length, 2);
  return messages;
}

assert.deepEqual(await cross(current, previous), await cross(previous, current));
assert.deepEqual(await exercise(current), await exercise(previous));
console.log('Workflow snapshots resume both ways; callbacks, termination, journal and diagnostics match');
