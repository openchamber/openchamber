import { hasRightToLeftText, isolateInsertedText } from "@/lib/i18n/textDirection";

export type I18nValue = string | number | boolean | null | undefined;

export type I18nParams = Record<string, I18nValue>;

const PARAMETER = /%\{([A-Za-z_]\w*)\}/g;

export function formatTemplate(template: string, params?: I18nParams): string {
  if (!params) return template.replace(PARAMETER, "{$1}");
  const sentenceHasRightToLeft = hasRightToLeftText(template);
  return template.replace(PARAMETER, (_match, name: string) => {
    const value = params[name];
    if (value === null || value === undefined) return `{${name}}`;
    const text = String(value);
    return text === value ? isolateInsertedText(text, sentenceHasRightToLeft) : text;
  });
}

export function templateParts(template: string): Array<{ text: string } | { name: string }> {
  const parts: Array<{ text: string } | { name: string }> = [];
  let last = 0;
  for (const match of template.matchAll(PARAMETER)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: template.slice(last, index) });
    parts.push({ name: match[1] });
    last = index + match[0].length;
  }
  if (last < template.length) parts.push({ text: template.slice(last) });
  return parts;
}

const PLURAL = /\{count, plural,((?:[^{}]|\{[^{}]*\})*)\}/g;
const PLURAL_CASE = /(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

export function applyPluralTemplate(template: string, count: number, category: string, number: string): string {
  return template.replace(PLURAL, (_match, body: string) => {
    const cases = new Map<string, string>();
    for (const [, selector, text] of body.matchAll(PLURAL_CASE)) cases.set(selector, text);
    const chosen = cases.get(`=${count}`) ?? cases.get(category) ?? cases.get("other") ?? "";
    return chosen.replace(/#/g, number);
  });
}
