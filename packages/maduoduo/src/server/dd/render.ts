import { compactExecutionReport } from './report-summary.js';
import type { DdApprovalRecord } from './store.js';

const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const FENCE = /^\s{0,3}(```|~~~)/;

const convertLine = (line: string): string => {
  const heading = line.match(HEADING);
  if (heading) {
    return `**${heading[1]}**`;
  }
  if (HR.test(line)) {
    return '────────';
  }
  const quote = line.match(QUOTE);
  if (quote) {
    return `▎${quote[1]}`;
  }
  const bullet = line.match(BULLET);
  if (bullet) {
    return `${bullet[1]}• ${bullet[2]}`;
  }
  return line;
};

// Local copy of the Feishu markdown converter so the dd module stays
// independent of the sibling feishu port.
const toLarkMarkdown = (value: unknown): string => {
  const text = typeof value === 'string' ? value : String(value ?? '');
  if (!text) {
    return '';
  }

  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (FENCE.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) {
        return line;
      }
      return convertLine(line);
    })
    .join('\n');
};

const truncate = (value: unknown, max = 400): string => {
  const text = typeof value === 'string' ? value : String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

const shortId = (sessionId: unknown): string => (
  typeof sessionId === 'string' && sessionId.length > 12 ? sessionId.slice(-8) : (typeof sessionId === 'string' ? sessionId : '')
);

export interface FeishuCardText {
  tag: string;
  content: string;
}

export interface FeishuCardButton {
  tag: 'button';
  text: FeishuCardText;
  type: string;
  value: Record<string, unknown>;
}

export interface FeishuCardElement {
  tag: string;
  text?: FeishuCardText;
  elements?: FeishuCardText[];
  actions?: FeishuCardButton[];
}

export interface FeishuCard {
  config: { wide_screen_mode: boolean; update_multi: boolean };
  header: { template: string; title: FeishuCardText };
  elements: FeishuCardElement[];
}

export interface DdRendered {
  text: string;
  card: FeishuCard | null;
}

export interface DdContextLike {
  contextState?: string;
  usedTokens?: number | null;
  limitTokens?: number | null;
  percent?: number | null;
}

export interface DdSessionView extends DdContextLike {
  sessionId: string;
  name?: string;
  workspace?: string;
  status?: string;
  modelOverride?: string;
  [key: string]: unknown;
}

export interface DdStatusView {
  controllerRunning: boolean;
  connected: boolean;
  serverAvailable: boolean;
  serverVersion?: string | null;
  discoverySource?: string;
  sessionsCount?: number;
  modelsCount?: number;
  defaultSessionId?: string;
  modelOverride?: string;
}

export interface DdExecutionReportView {
  ok: boolean;
  status?: string;
  finalText?: string;
  summary?: string;
  context?: string;
  stopped?: unknown;
  error?: unknown;
}

export interface DdQuestionOption {
  label?: unknown;
  description?: unknown;
  [key: string]: unknown;
}

export interface DdQuestionItem {
  header?: unknown;
  question?: unknown;
  multiple?: boolean;
  options?: DdQuestionOption[];
  [key: string]: unknown;
}

export interface DdQuestionRequest {
  id?: string;
  sessionID?: string;
  questions?: DdQuestionItem[];
  [key: string]: unknown;
}

interface CardInput {
  template?: string;
  title: string;
  lines?: string | Array<string | null | undefined | false>;
  buttons?: FeishuCardButton[];
  note?: string;
}

export const contextLabel = (session: DdContextLike | null | undefined): string => {
  const state = session?.contextState;
  const percent = session?.percent;
  if (state === 'available' && typeof percent === 'number' && Number.isFinite(percent)) {
    return `${session?.usedTokens ?? '?'}/${session?.limitTokens ?? '?'} (${percent.toFixed(1)}%)`;
  }
  if (state === 'empty') return '0%';
  if (state === 'calculating') return '计算中';
  return '不可用';
};

export const riskLabel = (percent: unknown): string | null => {
  if (!Number.isFinite(percent)) return null;
  const value = Number(percent);
  if (value >= 95) return '高风险';
  if (value >= 85) return '建议 compact/rollover';
  if (value >= 70) return '接近上限';
  return null;
};

const card = ({ template = 'blue', title, lines, buttons = [], note }: CardInput): FeishuCard => {
  const elements: FeishuCardElement[] = [];
  const content = toLarkMarkdown((Array.isArray(lines) ? lines : [lines]).filter(Boolean).join('\n'));
  elements.push({ tag: 'div', text: { tag: 'lark_md', content: content || '（无内容）' } });
  if (note) {
    elements.push({ tag: 'hr' });
    elements.push({ tag: 'note', elements: [{ tag: 'plain_text', content: truncate(note, 300) }] });
  }
  if (buttons.length > 0) {
    elements.push({ tag: 'action', actions: buttons });
  }
  return {
    config: { wide_screen_mode: true, update_multi: true },
    header: { template, title: { tag: 'plain_text', content: truncate(title, 120) } },
    elements,
  };
};

export const renderHelp = (): DdRendered => {
  const lines = [
    '**会话**',
    '/dd ls · /dd ls full · /dd <序号> · /dd cur · /dd cur <序号>',
    '**执行**',
    '/dd new [任务] · /dd <序号> <任务> · /dd <序号> stop · /dd <序号> sum · /dd <序号> tail [N|full]',
    '**模式与模型**',
    '/dd <序号> build · /dd <序号> plan · /dd <序号> models [模型|default]',
    '**会话维护**',
    '/dd <序号> compact · /dd <序号> rollover [标题]',
    '**其他**',
    '/dd status · /dd pending · /dd hot · /dd risk · /dd default · /dd default clear · /dd exit · /dd file <路径>',
    '',
    '裸 /compact、/module 不会转发；模型切换请用 /dd <序号> models <模型名>。',
    'build/plan、retry、pause、汇报进展 等为文本约束（非 TUI 原生模式切换）。',
  ];
  return { text: lines.join('\n'), card: card({ template: 'blue', title: '码多多帮助', lines }) };
};

export const renderStatus = (status: DdStatusView): DdRendered => {
  const lines = [
    `控制器：${status.controllerRunning ? '运行中' : '未运行'}`,
    `飞书长连接：${status.connected ? '已连接' : '未连接'}`,
    `码多多 Server：${status.serverAvailable ? `可用${status.serverVersion ? ` (${status.serverVersion})` : ''}` : '不可用'}`,
    `发现来源：${status.discoverySource || '无'}`,
    `会话数：${status.sessionsCount ?? 0}`,
    `模型数：${status.modelsCount ?? 0}`,
    `默认会话：${status.defaultSessionId ? shortId(status.defaultSessionId) : '未选择'}`,
    `模型覆盖：${status.modelOverride || '无'}`,
  ];
  return { text: lines.join('\n'), card: card({ template: status.serverAvailable ? 'green' : 'orange', title: '码多多状态', lines }) };
};

export const renderList = ({ sessions, total, full }: { sessions: DdSessionView[]; total: number; full: boolean }): DdRendered => {
  const lines = sessions.map((session, i) => {
    const parts = [`${i + 1}. ${truncate(session.name || shortId(session.sessionId), 40)}`];
    if (full && session.workspace) parts.push(`· ${truncate(session.workspace, 60)}`);
    parts.push(`· ${session.status || 'recent'}`);
    if (session.modelOverride) parts.push(`· ${session.modelOverride}`);
    if (full) parts.push(`· 上下文 ${contextLabel(session)}`);
    return parts.join(' ');
  });
  const body = lines.length > 0 ? lines : ['最近没有发现会话。'];
  if (total > sessions.length) body.push(`… 共 ${total} 个会话，显示前 ${sessions.length} 个`);
  body.push('', '使用 /dd <序号> 选择，/dd <序号> <任务> 执行。');
  return { text: body.join('\n'), card: card({ template: 'blue', title: '码多多列表', lines: body }) };
};

export const renderCurrent = (session: DdSessionView): DdRendered => {
  const lines = [
    `标题：${truncate(session.name || '未命名', 60)}`,
    `ID：${session.sessionId}`,
    `工作区：${session.workspace || '未知'}`,
    `状态：${session.status || 'recent'}`,
    `上下文：${contextLabel(session)}`,
    `模型覆盖：${session.modelOverride || '无'}`,
  ];
  return { text: lines.join('\n'), card: card({ template: 'blue', title: '当前会话', lines }) };
};

export const renderExecution = (report: DdExecutionReportView): DdRendered => {
  const raw = typeof report.finalText === 'string' && report.finalText.trim()
    ? report.finalText
    : (typeof report.summary === 'string' ? report.summary : '');
  const lines = [
    `状态：${report.status || (report.ok ? 'ok' : 'error')}`,
    compactExecutionReport(raw),
  ];
  if (report.context) lines.push(`上下文：${report.context}`);
  if (report.stopped) lines.push(`已停止：${String(report.stopped)}`);
  if (report.error) lines.push(`错误：${truncate(report.error, 300)}`);
  const template = report.ok && !report.stopped ? 'green' : 'red';
  return { text: lines.join('\n'), card: card({ template, title: '码多多执行报告', lines }) };
};

export const renderCompact = ({ before, after, saved }: { before?: string; after?: string; saved?: string }): DdRendered => {
  const lines = [
    `压缩前：${before || '不可用'}`,
    `压缩后：${after || '不可用'}`,
    `节省：${saved || '不可用'}`,
  ];
  return { text: lines.join('\n'), card: card({ template: 'green', title: '码多多压缩完成', lines }) };
};

export const renderRisk = (sessions: DdSessionView[]): DdRendered => {
  const lines = sessions.map((session, i) => {
    const risk = riskLabel(session.percent);
    return `${i + 1}. ${truncate(session.name || shortId(session.sessionId), 36)} · ${contextLabel(session)}${risk ? ` · ${risk}` : ''}`;
  });
  const body = lines.length > 0 ? lines : ['没有可用上下文数据。'];
  return { text: body.join('\n'), card: card({ template: 'orange', title: '上下文风险', lines: body }) };
};

export const renderText = (title: string, text: string, template = 'blue'): DdRendered => ({
  text,
  card: card({ template, title, lines: [text] }),
});

export const renderPermission = ({ approval, sessionName }: { approval: DdApprovalRecord; sessionName?: string }): DdRendered => {
  const lines = [
    `会话：${truncate(sessionName || approval.sessionId || '未知', 60)}`,
    `权限：${approval.permission || '未知'}`,
    `目标：${truncate((approval.patterns || []).join(', ') || '未知', 200)}`,
  ];
  // Card 1.0 button: the click callback carries this `value` in
  // `action.value` when the app has `card.action.trigger` over long connection.
  const makeButton = (label: string, type: string, ddAction: string): FeishuCardButton => ({
    tag: 'button',
    text: { tag: 'plain_text', content: label },
    type,
    value: { dd_action: ddAction, approvalId: approval.approvalId },
  });
  const buttons = [
    makeButton('允许本次', 'primary', 'permission_once'),
    makeButton('始终允许', 'default', 'permission_always'),
    makeButton('拒绝', 'danger', 'permission_reject'),
  ];
  return { text: lines.join('\n'), card: card({ template: 'orange', title: '码多多权限审批', lines, buttons, note: '若未配置卡片回调，将在超时后按拒绝处理。' }) };
};

export const renderQuestion = ({ request, sessionName }: { request: DdQuestionRequest; sessionName?: string }): DdRendered => {
  const questions = Array.isArray(request?.questions) ? request.questions : [];
  const lines = [`会话：${truncate(sessionName || request?.sessionID || '未知', 60)}`];
  const buttons: FeishuCardButton[] = [];
  questions.forEach((question, qi) => {
    const header = typeof question?.header === 'string' ? question.header.trim() : '';
    const text = typeof question?.question === 'string' ? question.question.trim() : '';
    lines.push('', `**${header || `问题 ${qi + 1}`}**`);
    if (text) lines.push(text);
    const options = Array.isArray(question?.options) ? question.options : [];
    options.forEach((option, oi) => {
      const label = typeof option?.label === 'string' ? option.label : '';
      const description = typeof option?.description === 'string' ? option.description : '';
      if (!label) return;
      lines.push(`${oi + 1}. ${label}${description ? ` —— ${truncate(description, 60)}` : ''}`);
      buttons.push({
        tag: 'button',
        text: { tag: 'plain_text', content: truncate(label, 28) },
        type: oi === 0 ? 'primary' : 'default',
        value: {
          dd_action: 'question_answer',
          questionId: request?.id,
          questionIndex: qi,
          answer: label,
        },
      });
    });
    if (question?.multiple) lines.push('（可多选：先点一个选项，再点其它选项）');
    buttons.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '自定义回答' },
      type: 'default',
      value: { dd_action: 'question_custom', questionId: request?.id, questionIndex: qi },
    });
  });
  buttons.push({
    tag: 'button',
    text: { tag: 'plain_text', content: '忽略问题' },
    type: 'danger',
    value: { dd_action: 'question_reject', questionId: request?.id },
  });
  return {
    text: lines.join('\n'),
    card: card({
      template: 'orange',
      title: '码多多提问',
      lines,
      buttons,
      note: '点“自定义回答”后，直接在飞书发送一条文字消息作为答案。',
    }),
  };
};

export { card as buildCard, shortId };
