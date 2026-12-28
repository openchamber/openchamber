import path from 'node:path';
import readline from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('fake-pi 1.2.3\n');
  process.exit(0);
}

let state = {
  sessionId: `fake-pi-${process.pid}`,
  sessionFile: path.join(process.cwd(), 'fake-pi-session.jsonl'),
  model: { provider: 'fake', id: 'model-a', name: 'Model A' },
  thinkingLevel: 'high',
};
const send = (payload) => {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
};
const respond = (id, command, data = null) => {
  const payload = { id, type: 'response', command, success: true };
  if (data !== null) payload.data = data;
  send(payload);
};
const emitAfter = (_delay, events) => {
  setImmediate(() => {
    for (const event of events) send(event);
  });
};

const finishTurn = (text) => {
  emitAfter(5, [
    { type: 'agent_start' },
    { type: 'turn_start' },
    { type: 'message_start', message: { role: 'assistant', content: [] } },
    { type: 'message_update', assistantMessageEvent: { type: 'text_start' } },
    { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: text } },
    { type: 'message_update', assistantMessageEvent: { type: 'text_end' } },
    {
      type: 'message_end',
      message: {
        role: 'assistant',
        stopReason: 'stop',
        content: [
          { type: 'thinking', thinking: 'thinking' },
          { type: 'text', text },
        ],
      },
    },
    { type: 'turn_end', message: { role: 'assistant' }, toolResults: [] },
    { type: 'agent_end' },
    { type: 'agent_settled' },
  ]);
};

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
      if (id) respond(id, 'get_state', state);
      break;
    case 'get_available_models':
      if (id) respond(id, 'get_available_models', {
        models: [
          { provider: 'fake', id: 'model-a', name: 'Model A', reasoning: true, contextWindow: 128000, maxTokens: 32768, input: ['text', 'image'] },
          { provider: 'fake', id: 'model-b', name: 'Model B', reasoning: false, contextWindow: 64000, maxTokens: 8192, input: ['text'] },
        ],
      });
      break;
    case 'get_available_thinking_levels':
      if (id) respond(id, 'get_available_thinking_levels', { levels: ['low', 'high'] });
      break;
    case 'get_commands':
      if (id) respond(id, 'get_commands', {
        commands: [
          { name: 'compact', description: 'Compact context', source: 'prompt' },
          { name: 'verify-skill', description: 'A skill', source: 'skill' },
        ],
      });
      break;
    case 'set_model':
      state = { ...state, model: { provider: String(command.provider), id: String(command.modelId), name: String(command.modelId) } };
      if (id) respond(id, 'set_model', state.model);
      break;
    case 'set_thinking_level':
      state = { ...state, thinkingLevel: String(command.level) };
      if (id) respond(id, 'set_thinking_level');
      break;
    case 'prompt': {
      if (id) respond(id, 'prompt');
      const message = String(command.message ?? '');
      if (message === 'ask question') {
        emitAfter(5, [{
          type: 'extension_ui_request',
          id: 'q1',
          method: 'select',
          title: 'Pick one',
          options: ['A', 'B'],
        }]);
      } else if (message === 'no settle') {
        emitAfter(5, [
          { type: 'agent_start' },
          { type: 'message_start', message: { role: 'assistant', content: [] } },
          { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'partial' } },
        ]);
      } else {
        finishTurn('ok');
      }
      break;
    }
    case 'steer':
      if (id) respond(id, 'steer');
      break;
    case 'abort':
      if (id) respond(id, 'abort');
      emitAfter(5, [{ type: 'agent_settled' }]);
      break;
    case 'extension_ui_response':
      emitAfter(5, [{
        type: 'message_start',
        message: { role: 'assistant', content: [] },
      }, {
        type: 'message_end',
        message: {
          role: 'assistant',
          stopReason: 'stop',
          content: [{ type: 'text', text: `picked:${String(command.value ?? command.confirmed)}` }],
        },
      }, { type: 'agent_settled' }]);
      break;
    default:
      if (id) send({ id, type: 'response', command: command.type, success: false, error: 'Unknown command' });
  }
});
