// /dd command router. Command semantics follow the bundled dd-bridge
// references/command-protocol.md; this module only parses intent.

export type DdTailMode = 'last' | 'full' | 'count';
export type DdAgentMode = 'build' | 'plan';

export type DdIntent =
  | { action: 'empty' }
  | { action: 'help' }
  | { action: 'status' }
  | { action: 'list'; full: boolean }
  | { action: 'current'; index: number | null }
  | { action: 'pending' }
  | { action: 'risk' }
  | { action: 'default'; clear: boolean }
  | { action: 'clear_default' }
  | { action: 'select'; index: number }
  | { action: 'new'; index: number | null; task: string | null }
  | { action: 'compact'; index: number | null }
  | { action: 'rollover'; index: number | null; title: string | null }
  | { action: 'models'; index: number | null; query: string | null; clear: boolean }
  | { action: 'sum'; index: number | null }
  | { action: 'tail'; index: number | null; mode: DdTailMode; count?: number }
  | { action: 'stop'; index: number | null }
  | { action: 'mode'; index: number | null; mode: DdAgentMode }
  | { action: 'retry' | 'pause' | 'report_progress'; index: number | null }
  | { action: 'send'; index: number | null; task: string }
  | { action: 'file'; path: string }
  | { action: 'reject_slash'; command: string };

const MODEL_SWITCH_PREFIXES = [
  '切换模型为', '模型切换为', '设置模型为', '设定模型为', '模型设置为',
  '换模型为', '改模型为', '模型改为', '切到', '换成', '改为', '用',
];

const CONTROL_ALIASES = new Set(['exit', 'clear']);
const STOP_ALIASES = new Set(['stop', 'cancel', '停止', '中断当前执行', '取消']);
const PAUSE_ALIASES = new Set(['pause', '暂停']);
const RETRY_ALIASES = new Set(['retry', '重试', '重试上一步', '重试上一步操作']);
const PROGRESS_ALIASES = new Set(['汇报进展', '进展', 'progress', '最近输出']);
const COMPACT_ALIASES = new Set(['compact', '/compact', '压缩上下文', '压缩']);
const APPROVE_ALIASES = new Set([
  'ok', 'go', '同意', '同意继续', '同意建议', '同意建议，继续执行', '继续', '继续执行',
]);

const parseIndexPrefix = (text: string): { index: number; rest: string } | null => {
  const match = /^(\d{1,3})(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return null;
  return { index: Number(match[1]), rest: (match[2] || '').trim() };
};

const modelSwitchQuery = (text: string): string | null => {
  for (const prefix of MODEL_SWITCH_PREFIXES) {
    if (text.startsWith(prefix)) {
      const query = text.slice(prefix.length).trim();
      if (query) return query;
      return '';
    }
  }
  return null;
};

const parseNumberedBody = (index: number, body: string): DdIntent => {
  const lower = body.toLowerCase();
  if (!body) return { action: 'select', index };
  if (lower === 'new') return { action: 'new', index, task: null };
  if (lower === 'new' || lower.startsWith('new ')) return { action: 'new', index, task: body.slice(4).trim() || null };
  if (lower === 'compact' || lower === '/compact' || lower === '压缩上下文') return { action: 'compact', index };
  if (lower === 'rollover') return { action: 'rollover', index, title: null };
  if (lower.startsWith('rollover ')) return { action: 'rollover', index, title: body.slice(9).trim() || null };
  if (lower === 'models') return { action: 'models', index, query: null, clear: false };
  if (lower.startsWith('models ')) {
    const query = body.slice(7).trim();
    if (!query || query.toLowerCase() === 'default') return { action: 'models', index, query: null, clear: true };
    return { action: 'models', index, query, clear: false };
  }
  if (lower === 'sum' || lower === 'summary') return { action: 'sum', index };
  if (lower === 'tail') return { action: 'tail', index, mode: 'last' };
  if (lower === 'tail full') return { action: 'tail', index, mode: 'full' };
  const tailCount = lower.match(/^tail\s+(\d{1,2})$/);
  if (tailCount) return { action: 'tail', index, mode: 'count', count: Number(tailCount[1]) };
  if (STOP_ALIASES.has(lower)) return { action: 'stop', index };
  if (lower === 'build' || lower === 'plan') return { action: 'mode', index, mode: lower };
  const modeSwitch = /^切到\s*(build|plan)$/i.exec(body);
  if (modeSwitch) return { action: 'mode', index, mode: modeSwitch[1].toLowerCase() as DdAgentMode };
  const modelQuery = modelSwitchQuery(body);
  if (modelQuery !== null) return { action: 'models', index, query: modelQuery || null, clear: false };
  return { action: 'send', index, task: body };
};

const parseDd = (rest: string): DdIntent => {
  if (!rest) return { action: 'help' };
  const lower = rest.toLowerCase();
  if (lower === 'help' || lower === '?') return { action: 'help' };
  if (lower === 'status') return { action: 'status' };
  if (lower === 'ls') return { action: 'list', full: false };
  if (lower === 'ls full') return { action: 'list', full: true };
  if (lower === 'cur' || lower === 'current' || lower === '当前' || lower === '当前会话') return { action: 'current', index: null };
  if (lower === 'pending') return { action: 'pending' };
  if (lower === 'hot' || lower === 'risk') return { action: 'risk' };
  if (lower === 'default') return { action: 'default', clear: false };
  if (lower === 'default clear') return { action: 'default', clear: true };
  if (CONTROL_ALIASES.has(lower)) return { action: 'clear_default' };
  if (lower === 'build' || lower === 'plan') return { action: 'mode', index: null, mode: lower };
  const modeSwitch = /^切到\s*(build|plan)$/i.exec(rest);
  if (modeSwitch) return { action: 'mode', index: null, mode: modeSwitch[1].toLowerCase() as DdAgentMode };
  if (lower === 'new') return { action: 'new', index: null, task: null };
  if (lower.startsWith('new ')) return { action: 'new', index: null, task: rest.slice(4).trim() || null };
  if (lower.startsWith('file ')) return { action: 'file', path: rest.slice(5).trim() };
  if (COMPACT_ALIASES.has(lower)) return { action: 'compact', index: null };
  if (lower === 'models') return { action: 'models', index: null, query: null, clear: false };
  if (lower.startsWith('models ')) {
    const query = rest.slice(7).trim();
    if (!query || query.toLowerCase() === 'default') return { action: 'models', index: null, query: null, clear: true };
    return { action: 'models', index: null, query, clear: false };
  }
  if (lower === 'sum' || lower === 'summary') return { action: 'sum', index: null };
  if (lower === 'tail') return { action: 'tail', index: null, mode: 'last' };
  if (STOP_ALIASES.has(lower)) return { action: 'stop', index: null };
  if (RETRY_ALIASES.has(lower)) return { action: 'retry', index: null };
  if (PAUSE_ALIASES.has(lower)) return { action: 'pause', index: null };
  if (PROGRESS_ALIASES.has(lower)) return { action: 'report_progress', index: null };

  const numbered = parseIndexPrefix(rest);
  if (numbered) return parseNumberedBody(numbered.index, numbered.rest);
  return { action: 'send', index: null, task: rest };
};

const parseNatural = (text: string): DdIntent => {
  const ddMatch = /^码多多\s*(\d{1,3})?\s*[，,、:：]?\s*([\s\S]*)$/.exec(text);
  if (ddMatch && (ddMatch[1] || ddMatch[2])) {
    const index = ddMatch[1] ? Number(ddMatch[1]) : null;
    const body = (ddMatch[2] || '').trim();
    if (!body) return { action: 'current', index };
    if (index !== null) return parseNumberedBody(index, body);
    return parseDd(body);
  }
  const lower = text.toLowerCase();
  if (STOP_ALIASES.has(lower)) return { action: 'stop', index: null };
  if (PAUSE_ALIASES.has(lower)) return { action: 'pause', index: null };
  if (RETRY_ALIASES.has(lower)) return { action: 'retry', index: null };
  if (PROGRESS_ALIASES.has(lower)) return { action: 'report_progress', index: null };
  if (COMPACT_ALIASES.has(lower)) return { action: 'compact', index: null };
  if (APPROVE_ALIASES.has(lower)) return { action: 'send', index: null, task: text };
  if (lower === 'build' || lower === 'plan') return { action: 'mode', index: null, mode: lower };
  const modeSwitch = /^切到\s*(build|plan)$/i.exec(text);
  if (modeSwitch) return { action: 'mode', index: null, mode: modeSwitch[1].toLowerCase() as DdAgentMode };
  const modelQuery = modelSwitchQuery(text);
  if (modelQuery !== null) return { action: 'models', index: null, query: modelQuery || null, clear: false };
  return { action: 'send', index: null, task: text };
};

export const parseCommand = (rawInput: unknown): DdIntent => {
  const text = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!text) return { action: 'empty' };

  if (text.startsWith('/')) {
    const lower = text.toLowerCase();
    if (lower === '/dd') return { action: 'help' };
    if (lower.startsWith('/dd ')) return parseDd(text.slice(4).trim());
    // Only /dd is forwarded; every other slash command is rejected.
    return { action: 'reject_slash', command: text };
  }

  if (/^dd(\s|$)/i.test(text)) return parseDd(text.replace(/^dd\s*/i, '').trim());
  return parseNatural(text);
};

export const HELP_TEXT = Object.freeze({
  commands: [
    '/dd ls', '/dd ls full', '/dd <序号>', '/dd cur', '/dd status', '/dd pending',
    '/dd new', '/dd new <任务>', '/dd <序号> <任务>', '/dd <序号> new [任务]',
    '/dd <序号> compact', '/dd <序号> rollover [标题]',
    '/dd models [模型|default]', '/dd <序号> models [模型|default]',
    '/dd <序号> sum', '/dd <序号> tail [N|full]', '/dd file <路径>',
    '/dd hot', '/dd risk', '/dd default', '/dd default clear', '/dd exit',
  ],
  natural: ['码多多1，切到 build', '码多多1，汇报进展', '压缩上下文', '切换模型为 gpt-5.5', '同意继续'],
  limitations: ['裸 /compact、/module 不转发；模型切换使用 /dd <序号> models <模型名>'],
});

export { MODEL_SWITCH_PREFIXES, STOP_ALIASES, APPROVE_ALIASES };
