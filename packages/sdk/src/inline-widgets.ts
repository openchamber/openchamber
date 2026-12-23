import type { JsonValue } from './contract.ts';
import type { GuestTone, TrackerIdentifierKind } from './manifest.ts';

export const GUEST_INLINE_WIDGETS_MAX = 8;
export const GUEST_INLINE_WIDGET_ARGS_MAX = 4;
export const GUEST_INLINE_WIDGET_ARG_MAX = 512;
export const GUEST_INLINE_WIDGET_PARTS_MAX = 16;
export const GUEST_INLINE_WIDGET_TEXT_MAX = 120;
export const GUEST_INLINE_WIDGET_LABEL_MAX = 40;
export const GUEST_INLINE_WIDGET_URL_MAX = 2_048;
export const GUEST_INLINE_WIDGET_BODY_MAX = 4_000;

export type GuestInlineWidgetAction =
  | { service: { path: string; body?: JsonValue | undefined } }
  | { block: { name: string; args?: Record<string, string> | undefined } }
  | { url: string };

export type GuestInlineWidgetPart =
  | { icon: string }
  | { text: string; tone?: GuestTone | undefined; mono?: boolean | undefined }
  | { badge: string; tone: GuestTone }
  | { button: { icon?: string | undefined; label?: string | undefined; title: string; action: GuestInlineWidgetAction } }
  | { progress: { value: number; max: number } };

export type GuestInlineWidget = {
  tone?: GuestTone | undefined;
  parts: GuestInlineWidgetPart[];
  action?: GuestInlineWidgetAction | undefined;
};

export type GuestInlineWidgetContribution = {
  name: string;
  description: string;
  args: string[];
  triggers: { urls: { origin: string; identifier: TrackerIdentifierKind; item: string[] } };
  widget?: GuestInlineWidget;
  content?: { path: string };
};

export const GUEST_INLINE_WIDGET_LINK_VALUES = ['id', 'url'] as const;

const PLACEHOLDER = /\{([a-z][A-Za-z0-9]{0,31})\}/g;

export const inlineWidgetPlaceholders = (value: string): string[] => Array.from(value.matchAll(PLACEHOLDER), (match) => match[1] ?? '');

const fillText = (value: string, values: Readonly<Record<string, string>>): string => (
  value.replace(PLACEHOLDER, (_whole, name: string) => (Object.hasOwn(values, name) ? values[name] ?? '' : ''))
);

const fillJson = (value: JsonValue, values: Readonly<Record<string, string>>): JsonValue => {
  const filled: JsonValue = JSON.parse(JSON.stringify(value).replace(PLACEHOLDER, (_whole, name: string) => (
    Object.hasOwn(values, name) ? JSON.stringify(values[name] ?? '').slice(1, -1) : ''
  )));
  return filled;
};

const fillAction = (action: GuestInlineWidgetAction, values: Readonly<Record<string, string>>): GuestInlineWidgetAction => {
  if ('url' in action) return { url: fillText(action.url, values) };
  if ('block' in action) {
    const args = action.block.args;
    return { block: { name: action.block.name, ...(args && { args: Object.fromEntries(Object.entries(args).map(([key, item]) => [key, fillText(item, values)])) }) } };
  }
  const body = action.service.body;
  return { service: { path: action.service.path, ...(body !== undefined && { body: fillJson(body, values) }) } };
};

const fillPart = (part: GuestInlineWidgetPart, values: Readonly<Record<string, string>>): GuestInlineWidgetPart => {
  if ('text' in part) return { ...part, text: fillText(part.text, values) };
  if ('badge' in part) return { ...part, badge: fillText(part.badge, values) };
  if ('button' in part) {
    const { label, title, action } = part.button;
    return { button: { ...part.button, ...(label !== undefined && { label: fillText(label, values) }), title: fillText(title, values), action: fillAction(action, values) } };
  }
  return part;
};

export const fillGuestInlineWidget = (template: GuestInlineWidget, values: Readonly<Record<string, string>>): GuestInlineWidget => ({
  ...(template.tone && { tone: template.tone }),
  parts: template.parts.map((part) => fillPart(part, values)),
  ...(template.action && { action: fillAction(template.action, values) }),
});
