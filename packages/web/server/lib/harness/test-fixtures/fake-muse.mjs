import readline from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('muse 1.4.1\n');
  process.exit(0);
}

const send = (payload) => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
};
const respond = (id, result) => send({ id, result });
const notify = (method, params) => send({ method, params });
const later = (fn) => setTimeout(fn, 5);

let sessionId = 'muse-1';
let approvalMode = 'onRequest';
let modelId = 'muse/pro';
let turnCounter = 0;
let activeTurn = null;
let pendingApproval = null;
let itemCounter = 0;
const itemIdFor = (prefix) => `${prefix}-${process.pid}-${++itemCounter}`;

const completeTurn = (turnId, terminal = 'completed') => {
  notify('turn/completed', { sessionId, turnId, terminal });
};

const handleTurn = async (turnId, text) => {
  activeTurn = turnId;
  if (text === 'permission') {
    pendingApproval = (choiceId) => {
      const itemId = itemIdFor('msg-ok');
      notify('approval/resolved', { sessionId, approvalId: 'appr-1' });
      notify('item/started', { sessionId, item: { itemId, revision: 1, kind: 'agentMessage', status: 'inProgress', text: `decision:${choiceId}` } });
      notify('item/completed', { sessionId, item: { itemId, revision: 2, kind: 'agentMessage', status: 'completed', text: `decision:${choiceId}` } });
      completeTurn(turnId);
    };
    notify('approval/requested', {
      sessionId,
      approvalId: 'appr-1',
      toolName: 'shell',
      subject: { kind: 'shell', command: 'ls', path: '', host: '', workspaceRoot: '/tmp' },
      availableChoices: [
        { choiceId: 'allow-once', decision: 'approved', label: 'Allow once', scope: 'once' },
        { choiceId: 'allow-session', decision: 'approved', label: 'Allow for this session', scope: 'session' },
        { choiceId: 'deny-once', decision: 'denied', label: 'Deny', scope: 'once' },
      ],
      stages: [],
    });
    return;
  }
  if (text === 'question') {
    notify('userInput/requested', {
      sessionId,
      userInputId: 'input-1',
      toolName: 'ask',
      questions: [{
        id: 'q1',
        header: 'Pick',
        question: 'Which?',
        options: [{ label: 'A', description: '' }, { label: 'B', description: '' }],
        selection: { mode: 'single' },
      }],
    });
    return;
  }
  if (text === 'slow') {
    notify('item/started', { sessionId, item: { itemId: itemIdFor('msg-slow'), revision: 1, kind: 'agentMessage', status: 'inProgress', text: 'partial' } });
    return;
  }
  const msgId = itemIdFor('msg');
  notify('item/started', { sessionId, item: { itemId: msgId, revision: 1, kind: 'agentMessage', status: 'inProgress', text: 'hi' } });
  notify('item/delta', { sessionId, itemId: msgId, field: 'text', delta: ' there' });
  notify('item/completed', { sessionId, item: { itemId: msgId, revision: 2, kind: 'agentMessage', status: 'completed', text: 'hi there' } });
  const toolId = itemIdFor('tool');
  notify('item/started', { sessionId, item: { itemId: toolId, revision: 1, kind: 'toolCall', status: 'inProgress', tool: 'shell', args: '{"command":"ls"}', callId: 'call-1' } });
  notify('item/completed', { sessionId, item: { itemId: toolId, revision: 2, kind: 'toolCall', status: 'completed', tool: 'shell', args: '{"command":"ls"}', callId: 'call-1', visibleOutput: 'out' } });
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
  const id = message.id;
  switch (message.method) {
    case 'initialize':
      respond(id, { schema: { fingerprint: 'fake' } });
      return;
    case 'initialized':
      return;
    case 'model/list':
      respond(id, {
        models: [
          {
            modelId: 'muse/pro',
            providerId: 'muse',
            displayLabel: 'Muse Pro',
            description: 'Muse flagship model',
            contextLimit: 128000,
            outputLimit: 32768,
            isDefault: true,
            defaultReasoningEffort: 'medium',
            variants: ['low', 'medium', 'high'],
          },
          {
            modelId: 'muse/fast',
            providerId: 'muse',
            displayLabel: 'Muse Fast',
            contextLimit: 64000,
            outputLimit: 16384,
            isDefault: false,
            variants: 'unknown',
          },
        ],
      });
      return;
    case 'session/start':
      sessionId = `muse-${++turnCounter}`;
      modelId = String(message.params?.modelId ?? modelId);
      approvalMode = String(message.params?.approvalMode ?? approvalMode);
      respond(id, {
        session: { sessionId, modelId, providerId: 'muse', approvalMode: { mode: approvalMode } },
        viewCursor: 'c1',
        history: { mode: 'inline', items: [] },
        pendingRequests: [],
      });
      return;
    case 'session/resume':
      sessionId = String(message.params?.sessionId ?? sessionId);
      respond(id, {
        session: { sessionId, modelId, providerId: 'muse', approvalMode: { mode: approvalMode } },
        viewCursor: 'c1',
        history: { mode: 'inline', items: [] },
        pendingRequests: [],
      });
      return;
    case 'session/setModel':
      modelId = String(message.params?.model?.modelId ?? modelId);
      respond(id, {});
      return;
    case 'session/setApprovalMode':
      approvalMode = String(message.params?.mode ?? approvalMode);
      respond(id, {});
      return;
    case 'turn/start': {
      const text = Array.isArray(message.params?.input)
        ? message.params.input.filter((block) => block?.type === 'text').map((block) => String(block.text ?? '')).join('\n')
        : '';
      const disposition = message.params?.ifBusy === 'steer' ? 'steered' : 'started';
      const turnId = disposition === 'steered' ? (activeTurn ?? `turn-${++turnCounter}`) : `turn-${++turnCounter}`;
      respond(id, { turnId, disposition });
      if (disposition === 'started') later(() => void handleTurn(turnId, text));
      return;
    }
    case 'turn/interrupt':
      respond(id, {});
      if (activeTurn) {
        const turnId = activeTurn;
        activeTurn = null;
        later(() => completeTurn(turnId, 'cancelled'));
      }
      return;
    case 'approval/decide': {
      const callback = pendingApproval;
      pendingApproval = null;
      respond(id, {});
      if (callback) callback(String(message.params?.choiceId ?? 'unknown'));
      return;
    }
    case 'userInput/answer': {
      const answers = Array.isArray(message.params?.answers) ? message.params.answers : [];
      const value = answers[0]?.selectedLabel ?? answers[0]?.freeText ?? 'none';
      const itemId = itemIdFor('msg-answer');
      respond(id, {});
      notify('item/started', { sessionId, item: { itemId, revision: 1, kind: 'agentMessage', status: 'inProgress', text: `answer:${value}` } });
      notify('item/completed', { sessionId, item: { itemId, revision: 2, kind: 'agentMessage', status: 'completed', text: `answer:${value}` } });
      if (activeTurn) {
        const turnId = activeTurn;
        activeTurn = null;
        completeTurn(turnId);
      }
      return;
    }
    case 'userInput/cancel':
      respond(id, {});
      if (activeTurn) {
        const turnId = activeTurn;
        activeTurn = null;
        completeTurn(turnId);
      }
      return;
    default:
      if (id !== undefined) respond(id, {});
  }
});
