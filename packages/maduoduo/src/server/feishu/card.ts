import { toLarkMarkdown } from './markdown.js';

export type FeishuCardKind = 'completion' | 'error' | 'test';

interface FeishuCardKindStyle {
  template: string;
  defaultTitle: string;
  defaultBody: string;
}

const KIND_STYLE: Record<FeishuCardKind, FeishuCardKindStyle> = {
  completion: { template: 'green', defaultTitle: '执行报告', defaultBody: '任务已完成。' },
  error: { template: 'red', defaultTitle: '码多多任务出错', defaultBody: '任务执行过程中出现错误。' },
  test: { template: 'blue', defaultTitle: '码多多飞书提醒测试', defaultBody: '如果你收到这条卡片，说明飞书机器人已连通。' },
};

const REPORT_BODY_MAX_CHARS = 4000;

export interface FeishuCardText {
  tag: 'lark_md' | 'plain_text';
  content: string;
}

export interface FeishuCardAction {
  tag: 'button';
  text: FeishuCardText;
  type: 'primary';
  url: string;
}

export interface FeishuCardElement {
  tag: 'div' | 'hr' | 'note' | 'action';
  text?: FeishuCardText;
  elements?: FeishuCardText[];
  actions?: FeishuCardAction[];
}

export interface FeishuCard {
  config: { wide_screen_mode: boolean; update_multi: boolean };
  header: { template: string; title: FeishuCardText };
  elements: FeishuCardElement[];
}

export interface BuildSessionCardOptions {
  kind?: string;
  title?: string;
  body?: string;
  sessionName?: string;
  projectName?: string;
  modelName?: string;
  actionUrl?: string;
  actionLabel?: string;
}

const truncate = (value: string, max = REPORT_BODY_MAX_CHARS): string =>
  value.length > max ? `${value.slice(0, max)}…` : value;

const isFeishuCardKind = (value: unknown): value is FeishuCardKind =>
  value === 'completion' || value === 'error' || value === 'test';

const isHttpUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\//i.test(value);

export const buildSessionCard = ({
  kind = 'completion',
  title,
  body,
  sessionName,
  projectName,
  modelName,
  actionUrl,
  actionLabel,
}: BuildSessionCardOptions = {}): FeishuCard => {
  const style = isFeishuCardKind(kind) ? KIND_STYLE[kind] : KIND_STYLE.completion;
  const elements: FeishuCardElement[] = [];

  const bodyText = truncate(toLarkMarkdown(typeof body === 'string' && body.trim() ? body.trim() : style.defaultBody));
  elements.push({ tag: 'div', text: { tag: 'lark_md', content: bodyText } });

  const meta: string[] = [];
  if (sessionName) meta.push(`会话：${sessionName}`);
  if (projectName) meta.push(`项目：${projectName}`);
  if (modelName) meta.push(`模型：${modelName}`);
  if (meta.length > 0) {
    elements.push({ tag: 'hr' });
    elements.push({ tag: 'note', elements: [{ tag: 'plain_text', content: truncate(meta.join('　·　'), 300) }] });
  }

  if (isHttpUrl(actionUrl)) {
    elements.push({
      tag: 'action',
      actions: [
        {
          tag: 'button',
          text: { tag: 'plain_text', content: actionLabel || '打开会话' },
          type: 'primary',
          url: actionUrl,
        },
      ],
    });
  }

  return {
    config: { wide_screen_mode: true, update_multi: true },
    header: {
      template: style.template,
      title: { tag: 'plain_text', content: truncate(title || style.defaultTitle, 120) },
    },
    elements,
  };
};
