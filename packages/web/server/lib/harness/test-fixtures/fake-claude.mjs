import readline from 'node:readline';

if (process.argv.includes('--version')) {
  process.stdout.write('2.1.86 (fake-claude)\n');
  process.exit(0);
}

const args = process.argv.slice(2);
const sessionIdArgIndex = args.indexOf('--session-id');
const resumeIndex = args.indexOf('--resume');
let sessionId = sessionIdArgIndex >= 0 ? args[sessionIdArgIndex + 1] : 'fake-claude-session';
if (resumeIndex >= 0) sessionId = args[resumeIndex + 1] ?? sessionId;
let permissionMode = 'default';
let activeSlow = null;
let pendingClientControls = new Map();
let nextControlId = 500;
let messageSeq = resumeIndex >= 0 ? 10 : 0;

const send = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);
const respondControl = (requestId, response) => send({
  type: 'control_response',
  response: { subtype: 'success', request_id: requestId, response },
});
const emit = (payload) => send({ ...payload, session_id: sessionId });
const requestChildControl = (request) => new Promise((resolve) => {
  const request_id = `child-${nextControlId++}`;
  pendingClientControls.set(request_id, resolve);
  emit({ type: 'control_request', request_id, request });
});

const emitAssistantMessage = (messageId, blocks, stopReason = 'end_turn') => {
  emit({
    type: 'stream_event',
    event: { type: 'message_start', message: { id: messageId, role: 'assistant' } },
  });
  blocks.forEach((block, index) => {
    if (block.type === 'text') {
      emit({ type: 'stream_event', event: { type: 'content_block_start', index, content_block: { type: 'text', text: '' } } });
      emit({ type: 'stream_event', event: { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } } });
      emit({ type: 'stream_event', event: { type: 'content_block_stop', index } });
    } else if (block.type === 'thinking') {
      emit({ type: 'stream_event', event: { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '' } } });
      emit({ type: 'stream_event', event: { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: block.thinking } } });
      emit({ type: 'stream_event', event: { type: 'content_block_stop', index } });
    } else if (block.type === 'tool_use') {
      emit({ type: 'stream_event', event: { type: 'content_block_start', index, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } } });
      emit({ type: 'stream_event', event: { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } } });
      emit({ type: 'stream_event', event: { type: 'content_block_stop', index } });
    }
  });
  emit({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { id: messageId, role: 'assistant', model: 'claude-sonnet', stop_reason: stopReason, content: blocks },
  });
};

const finishSuccess = (resultText) => {
  emit({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: resultText,
    session_id: sessionId,
    usage: { input_tokens: 10, output_tokens: 5 },
    total_cost_usd: 0.01,
  });
};

const handlePrompt = async (content) => {
  messageSeq += 1;
  const seq = messageSeq;
  const text = content.filter((block) => block?.type === 'text').map((block) => String(block.text ?? '')).join('\n');
  emit({ type: 'system', subtype: 'init', session_id: sessionId, model: 'claude-sonnet', slash_commands: ['compact', 'review'] });
  if (text === 'slow') {
    emitAssistantMessage(`msg-slow-${seq}`, [{ type: 'text', text: 'partial' }]);
    activeSlow = true;
    return;
  }
  if (text === 'permission') {
    const response = await requestChildControl({
      subtype: 'can_use_tool',
      tool_name: 'Bash',
      input: { command: 'ls' },
      tool_use_id: `tool-perm-${seq}`,
    });
    emitAssistantMessage(`msg-perm-${seq}`, [{ type: 'text', text: `behavior:${response?.behavior ?? 'none'}` }]);
    finishSuccess(`behavior:${response?.behavior ?? 'none'}`);
    return;
  }
  if (text === 'question') {
    const response = await requestChildControl({
      subtype: 'can_use_tool',
      tool_name: 'AskUserQuestion',
      input: {
        questions: [{ question: 'Pick?', header: 'Pick', options: [{ label: 'A' }, { label: 'B' }] }],
      },
      tool_use_id: `tool-question-${seq}`,
    });
    const answer = response?.updatedInput?.answers?.['Pick?'] ?? 'none';
    emitAssistantMessage(`msg-question-${seq}`, [{ type: 'text', text: `answer:${answer}` }]);
    finishSuccess(`answer:${answer}`);
    return;
  }
  emitAssistantMessage(`msg-${seq}`, [
    { type: 'thinking', thinking: 'thinking' },
    { type: 'text', text: 'Hello' },
    { type: 'tool_use', id: `tool-${seq}`, name: 'Bash', input: { command: 'echo hi' } },
  ]);
  emit({
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: `tool-${seq}`, content: 'hi', is_error: false }],
    },
  });
  finishSuccess('Hello');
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
  if (message.type === 'control_response') {
    const requestId = message.response?.request_id;
    const resolve = pendingClientControls.get(requestId);
    if (resolve) {
      pendingClientControls.delete(requestId);
      resolve(message.response?.response ?? null);
    }
    return;
  }
  if (message.type === 'control_request') {
    const requestId = message.request_id;
    const subtype = message.request?.subtype;
    if (subtype === 'initialize') {
      respondControl(requestId, {
        commands: [{ name: 'compact', description: 'Compact context' }],
        agents: [],
        output_style: 'default',
        available_output_styles: ['default'],
        models: [
          {
            value: 'default',
            displayName: 'Default',
            description: 'Default model',
            supportsEffort: true,
            supportedEffortLevels: ['low', 'medium', 'high'],
          },
          {
            value: 'sonnet',
            displayName: 'Sonnet',
            description: 'Sonnet model',
            supportsEffort: true,
            supportedEffortLevels: ['low', 'medium', 'high'],
          },
        ],
        account: { tokenSource: 'none' },
      });
      return;
    }
    if (subtype === 'set_permission_mode') {
      permissionMode = String(message.request?.mode ?? permissionMode);
      respondControl(requestId, { mode: permissionMode });
      return;
    }
    if (subtype === 'set_model') {
      respondControl(requestId, null);
      return;
    }
    if (subtype === 'apply_flag_settings') {
      respondControl(requestId, null);
      return;
    }
    if (subtype === 'interrupt') {
      respondControl(requestId, null);
      if (activeSlow) {
        activeSlow = false;
        emit({ type: 'result', subtype: 'success', is_error: false, result: '', session_id: sessionId });
      }
      return;
    }
    respondControl(requestId, null);
    return;
  }
  if (message.type === 'user') {
    const content = Array.isArray(message.message?.content) ? message.message.content : [];
    void handlePrompt(content);
  }
});
