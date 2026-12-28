import readline from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('codex-cli 1.4.0\n');
  process.exit(0);
}

if (process.argv.includes('debug') && process.argv.includes('models')) {
  process.stdout.write(JSON.stringify({
    models: [
      { slug: 'gpt-5', context_window: 272000, max_context_window: 272000, input_modalities: ['text', 'image'] },
      { slug: 'gpt-5-mini', context_window: 128000, max_context_window: 128000, input_modalities: ['text'] },
    ],
  }));
  process.exit(0);
}

let nextServerRequestId = 900;
const pendingServerRequests = new Map();
const send = (payload) => {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
};
const respond = (id, result) => send({ id, result });
const notify = (method, params) => send({ method, params });
const requestClient = (method, params) => new Promise((resolve) => {
  const id = nextServerRequestId++;
  pendingServerRequests.set(id, resolve);
  send({ id, method, params });
});
const later = (fn) => setTimeout(fn, 5);

let threadId = 'thr-1';
let turnCounter = 0;
let activeTurnId = null;
let cancelled = false;

const emitItemCompleted = (turnId) => notify('item/completed', {
  threadId,
  turnId,
  item: { id: `am-${turnId}`, type: 'agentMessage', text: 'hello world' },
});

const completeTurn = (turnId, status = 'completed', error = null) => {
  const turn = { id: turnId, status };
  if (error) turn.error = { message: error };
  notify('turn/completed', { threadId, turn });
};

const handleTurn = async (turnId, input) => {
  const text = input.filter((entry) => entry?.type === 'text').map((entry) => String(entry.text ?? '')).join('\n');
  notify('turn/started', { threadId, turn: { id: turnId } });
  if (text === 'slow') {
    notify('item/agentMessage/delta', { threadId, itemId: 'am-slow', delta: 'partial' });
    return;
  }
  if (text === 'permission') {
    const response = await requestClient('item/commandExecution/requestApproval', {
      itemId: 'cmd-perm',
      threadId,
      turnId,
      command: 'rm -rf tmp',
      cwd: '/tmp',
      reason: 'Careful',
    });
    notify('item/agentMessage/delta', { threadId, itemId: 'am-perm', delta: `decision:${response?.decision ?? 'none'}` });
    emitItemCompleted(turnId);
    completeTurn(turnId);
    return;
  }
  if (text === 'question') {
    const response = await requestClient('item/tool/requestUserInput', {
      itemId: 'ask-1',
      threadId,
      turnId,
      questions: [{
        id: 'q1',
        header: 'Pick',
        question: 'Which?',
        options: [{ label: 'A' }, { label: 'B' }],
      }],
    });
    const answer = response?.answers?.q1?.answers?.[0] ?? 'none';
    notify('item/agentMessage/delta', { threadId, itemId: 'am-q', delta: `answer:${answer}` });
    completeTurn(turnId);
    return;
  }
  notify('item/agentMessage/delta', { threadId, itemId: `am-${turnId}`, delta: 'hello ' });
  notify('item/agentMessage/delta', { threadId, itemId: `am-${turnId}`, delta: 'world' });
  notify('item/reasoning/summaryTextDelta', { threadId, itemId: `r-${turnId}`, delta: 'thinking' });
  notify('item/started', {
    threadId,
    turnId,
    item: { id: `cmd-${turnId}`, type: 'commandExecution', command: 'ls', cwd: '/tmp', status: 'inProgress' },
  });
  notify('item/completed', {
    threadId,
    turnId,
    item: { id: `cmd-${turnId}`, type: 'commandExecution', command: 'ls', cwd: '/tmp', aggregatedOutput: 'file.txt', exitCode: 0, status: 'completed' },
  });
  emitItemCompleted(turnId);
  completeTurn(turnId);
};

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (message.id !== undefined && pendingServerRequests.has(message.id)) {
    const resolve = pendingServerRequests.get(message.id);
    pendingServerRequests.delete(message.id);
    resolve(message.result ?? message.error ?? null);
    return;
  }
  if (message.method === 'initialize') {
    respond(message.id, { userAgent: 'codex/1.4.0' });
    return;
  }
  if (message.method === 'initialized') return;
  if (message.method === 'model/list') {
    respond(message.id, {
      data: [
        {
          id: 'gpt-5',
          displayName: 'GPT-5',
          description: 'Default model',
          isDefault: true,
          defaultReasoningEffort: 'medium',
          inputModalities: ['text', 'image'],
          supportedReasoningEfforts: [
            { reasoningEffort: 'low', description: 'Fastest' },
            { reasoningEffort: 'medium' },
            { reasoningEffort: 'high', description: 'Deepest' },
          ],
        },
        {
          id: 'gpt-5-mini',
          displayName: 'GPT-5 mini',
          defaultReasoningEffort: 'low',
          supportedReasoningEfforts: [{ reasoningEffort: 'low' }],
        },
      ],
      nextCursor: null,
    });
    return;
  }
  if (message.method === 'thread/start') {
    threadId = `thr-${++turnCounter}`;
    respond(message.id, { thread: { id: threadId }, model: message.params?.model ?? 'gpt-5', reasoningEffort: 'medium' });
    return;
  }
  if (message.method === 'thread/resume') {
    threadId = String(message.params?.threadId ?? 'thr-1');
    respond(message.id, { thread: { id: threadId }, model: 'gpt-5', reasoningEffort: 'medium' });
    return;
  }
  if (message.method === 'turn/start') {
    const turnId = `turn-${++turnCounter}`;
    activeTurnId = turnId;
    cancelled = false;
    respond(message.id, { turn: { id: turnId } });
    later(() => {
      if (activeTurnId === turnId) void handleTurn(turnId, Array.isArray(message.params?.input) ? message.params.input : []);
    });
    return;
  }
  if (message.method === 'turn/steer') {
    respond(message.id, { turn: { id: message.params?.expectedTurnId ?? activeTurnId } });
    if (activeTurnId) notify('item/agentMessage/delta', { threadId, itemId: 'am-steer', delta: 'steered' });
    return;
  }
  if (message.method === 'turn/interrupt') {
    cancelled = true;
    const turnId = String(message.params?.turnId ?? activeTurnId ?? 'turn-1');
    respond(message.id, {});
    later(() => {
      if (activeTurnId) {
        completeTurn(turnId, 'interrupted');
        activeTurnId = null;
      }
    });
    return;
  }
  if (message.id !== undefined) respond(message.id, {});
});
