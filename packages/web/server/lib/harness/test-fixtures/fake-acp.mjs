import readline from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('fake-acp 1.2.3\n');
  process.exit(0);
}

let sessionCounter = 0;
let modeId = 'ask';
let modelId = 'fake/model-a';
let thoughtLevel = 'medium';
const pendingClientRequests = new Map();
let nextClientRequestId = 100;
let activeSlow = null;

const send = (payload) => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
};
const respond = (id, result) => send({ id, result });
const notify = (method, params) => send({ method, params });
const requestClient = (method, params) => new Promise((resolve) => {
  const id = nextClientRequestId++;
  pendingClientRequests.set(id, resolve);
  send({ id, method, params });
});

const configOptions = () => [
  {
    type: 'select',
    id: 'model',
    category: 'model',
    name: 'Model',
    currentValue: modelId,
    options: [
      { value: 'fake/model-a', name: 'Fake Model A', description: 'First model' },
      { value: 'fake/model-b', name: 'Fake Model B', description: 'Second model' },
    ],
  },
  {
    type: 'select',
    id: 'thought_level',
    category: 'thought_level',
    name: 'Thinking',
    currentValue: thoughtLevel,
    options: [
      { value: 'low', name: 'Low' },
      { value: 'medium', name: 'Medium' },
      { value: 'high', name: 'High' },
    ],
  },
];

const sessionState = () => ({
  modes: {
    currentModeId: modeId,
    availableModes: [
      { id: 'ask', name: 'Ask', description: 'Ask before tools' },
      { id: 'allow', name: 'Allow', description: 'Run tools without asking' },
    ],
  },
  configOptions: configOptions(),
});

const emitUpdate = (sessionId, update) => notify('session/update', { sessionId, update });
const chunk = (sessionId, text) => emitUpdate(sessionId, {
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text },
});

const handlePrompt = async (id, params) => {
  const sessionId = String(params?.sessionId ?? '');
  const prompt = Array.isArray(params?.prompt) ? params.prompt : [];
  const text = prompt.filter((block) => block?.type === 'text').map((block) => String(block.text ?? '')).join('\n');
  if (text === 'slow') {
    chunk(sessionId, 'partial');
    activeSlow = { sessionId, resolve: () => respond(id, { stopReason: 'cancelled' }) };
    return;
  }
  if (text === 'permission') {
    const result = await requestClient('session/request_permission', {
      sessionId,
      toolCall: {
        toolCallId: 'call-perm',
        title: 'Bash',
        kind: 'execute',
        rawInput: { command: 'ls' },
      },
      options: [
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'allow-always', name: 'Allow always', kind: 'allow_always' },
        { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
      ],
    });
    chunk(sessionId, `selected:${result?.outcome?.optionId ?? result?.outcome?.outcome ?? 'none'}`);
    respond(id, { stopReason: 'end_turn' });
    return;
  }
  if (text === 'tool') {
    emitUpdate(sessionId, {
      sessionUpdate: 'tool_call',
      toolCallId: 'tool-1',
      title: 'Run echo',
      kind: 'execute',
      status: 'in_progress',
      rawInput: { command: 'echo hi' },
    });
    emitUpdate(sessionId, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tool-1',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'hi' } }],
      rawOutput: 'hi',
    });
    chunk(sessionId, 'done');
    respond(id, { stopReason: 'end_turn' });
    return;
  }
  chunk(sessionId, `echo:${text}`);
  respond(id, { stopReason: 'end_turn' });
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
  if (message.id !== undefined && pendingClientRequests.has(message.id)) {
    const resolve = pendingClientRequests.get(message.id);
    pendingClientRequests.delete(message.id);
    resolve(message.result ?? message.error ?? null);
    return;
  }
  if (message.method === 'initialize') {
    respond(message.id, {
      protocolVersion: 1,
      agentInfo: { name: 'Fake ACP', version: '1.2.3' },
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: true },
        sessionCapabilities: { list: {}, delete: {} },
      },
      authMethods: [],
    });
    return;
  }
  if (message.method === 'session/new') {
    sessionCounter += 1;
    const sessionId = `acp-${sessionCounter}`;
    respond(message.id, { sessionId, ...sessionState() });
    emitUpdate(sessionId, {
      sessionUpdate: 'available_commands_update',
      availableCommands: [
        { name: 'compact', description: 'Compact context' },
        { name: 'verify', description: 'Run checks', input: { hint: '<target>' } },
      ],
    });
    return;
  }
  if (message.method === 'session/load') {
    const sessionId = String(message.params?.sessionId ?? 'acp-unknown');
    respond(message.id, { sessionId, ...sessionState() });
    emitUpdate(sessionId, {
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'compact', description: 'Compact context' }],
    });
    return;
  }
  if (message.method === 'session/prompt') {
    void handlePrompt(message.id, message.params);
    return;
  }
  if (message.method === 'session/cancel') {
    if (activeSlow) {
      const resolve = activeSlow.resolve;
      activeSlow = null;
      resolve();
    }
    return;
  }
  if (message.method === 'session/set_mode') {
    modeId = String(message.params?.modeId ?? modeId);
    respond(message.id, {});
    return;
  }
  if (message.method === 'session/set_config_option') {
    const configId = String(message.params?.configId ?? '');
    const value = String(message.params?.value ?? '');
    if (configId === 'model') modelId = value;
    if (configId === 'thought_level') thoughtLevel = value;
    respond(message.id, { configOptions: configOptions() });
    return;
  }
  if (message.method === 'session/set_model') {
    modelId = String(message.params?.modelId ?? modelId);
    respond(message.id, {});
    return;
  }
  if (message.id !== undefined) {
    respond(message.id, {});
  }
});
