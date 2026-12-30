import path from 'node:path';
import readline from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('fake-omp 18.0.0\n');
  process.exit(0);
}

let state = {
  sessionId: `fake-omp-${process.pid}`,
  sessionFile: path.join(process.cwd(), 'fake-omp-session.jsonl'),
  model: { provider: 'fake', id: 'model-a', name: 'Model A' },
  thinkingLevel: 'medium',
};
let approvalMode = 'yolo';
const args = process.argv.slice(2);
const modeIndex = args.indexOf('--approval-mode');
if (modeIndex >= 0 && args[modeIndex + 1]) approvalMode = args[modeIndex + 1];

const send = (payload) => {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
};
const respond = (id, data = null) => {
  const payload = { id, type: 'response', success: true };
  if (data !== null) payload.data = data;
  send(payload);
};
const emitAfter = (events) => setImmediate(() => {
  for (const event of events) send(event);
});
const finishTurn = (text) => emitAfter([
  { type: 'agent_start' },
  { type: 'turn_start' },
  { type: 'message_start', message: { role: 'assistant', content: [] } },
  { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: text } },
  {
    type: 'message_end',
    message: {
      role: 'assistant',
      stopReason: 'stop',
      content: [{ type: 'thinking', thinking: 'thinking' }, { type: 'text', text }],
    },
  },
  { type: 'tool_execution_start', toolCallId: 't1', toolName: 'bash', args: { command: 'ls' } },
  { type: 'tool_execution_update', toolCallId: 't1', toolName: 'bash', partialResult: { output: 'ou' } },
  { type: 'tool_execution_end', toolCallId: 't1', toolName: 'bash', result: { output: 'out' }, isError: false },
  { type: 'agent_end', messages: [{ role: 'assistant', content: [{ type: 'text', text }] }], isTerminal: true },
]);

send({ type: 'ready', protocolVersion: 1 });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let command;
  try {
    command = JSON.parse(line);
  } catch {
    return;
  }
  const id = command.id ? String(command.id) : undefined;
  switch (command.type) {
    case 'get_state':
      if (id) respond(id, state);
      break;
    case 'get_available_models':
      if (id) respond(id, {
        models: [
          {
            provider: 'fake',
            id: 'model-a',
            name: 'Model A',
            contextWindow: 128000,
            maxTokens: 32768,
            thinking: { efforts: ['low', 'medium', 'high'], defaultLevel: 'medium' },
          },
          {
            provider: 'fake',
            id: 'model-b',
            name: 'Model B',
            contextWindow: 64000,
            maxTokens: 8192,
            thinking: { efforts: ['low', 'high'], defaultLevel: 'high' },
          },
        ],
      });
      break;
    case 'get_available_commands':
      if (id) respond(id, {
        commands: [{ name: 'compact', description: 'Compact context', input: { hint: '[instructions]' } }],
      });
      break;
    case 'set_event_filter':
      if (id) respond(id, { events: null, messageUpdates: 'delta' });
      break;
    case 'set_model':
      state = { ...state, model: { provider: String(command.provider), id: String(command.modelId), name: String(command.modelId) } };
      if (id) respond(id, state.model);
      break;
    case 'set_thinking_level':
      state = { ...state, thinkingLevel: String(command.level) };
      if (id) respond(id, {});
      break;
    case 'prompt': {
      if (id) respond(id, { requestId: id, agentInvoked: true });
      const message = String(command.message ?? '');
      if (message === 'permission') {
        emitAfter([{
          type: 'extension_ui_request',
          id: 'omp-perm-1',
          method: 'select',
          title: 'Allow tool: bash\nCommand: ls',
          options: ['Approve', 'Deny'],
        }]);
      } else if (message === 'slow') {
        emitAfter([
          { type: 'agent_start' },
          { type: 'turn_start' },
          { type: 'message_start', message: { role: 'assistant', content: [] } },
          { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'partial' } },
        ]);
      } else {
        finishTurn(`omp:${approvalMode}:${message}`);
      }
      break;
    }
    case 'steer':
      if (id) respond(id, {});
      break;
    case 'abort':
      if (id) respond(id, {});
      emitAfter([{ type: 'agent_end', isTerminal: true }]);
      break;
    case 'extension_ui_response':
      finishTurn(`decision:${String(command.value ?? command.confirmed)}`);
      break;
    default:
      if (id) send({ id, type: 'response', command: command.type, success: false, error: 'Unknown command' });
  }
});
