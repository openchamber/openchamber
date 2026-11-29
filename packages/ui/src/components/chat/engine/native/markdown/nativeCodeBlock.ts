import type { Element as HastElement } from 'hast';
import type { HighlightResult } from 'streamdown';
import { codeBlockHtml, codeLineHtml, codeLineInnerHtml } from '../../../markdown/codeBlockHtml';

type CodeLines = HighlightResult['tokens'];

export interface LiveCode {
  language: string;
  source: string;
  incomplete: boolean;
  shown: { code: string; language: string };
  sync(): void;
}

const isHastText = (node: { type: string }): node is { type: 'text'; value: string } => node.type === 'text' && 'value' in node;
const isHastElement = (node: { type: string }): node is HastElement => node.type === 'element';

export const singleCodeBlock = (children: readonly { type: string }[]): { pre: HastElement; code: HastElement } | null => {
  const elements = children.filter((child) => !(isHastText(child) && child.value.trim() === ''));
  const [pre] = elements;
  if (elements.length !== 1 || !isHastElement(pre) || pre.tagName !== 'pre' || pre.children.length !== 1) return null;
  const [code] = pre.children;
  return code.type === 'element' && code.tagName === 'code' ? { pre, code } : null;
};

export const plainCodeLines = (source: string, previous: CodeLines | null): CodeLines => source.split('\n').map((content, index) => {
  const line = previous?.[index];
  return line && line.map((token) => token.content).join('') === content ? line : [{ content }];
});

export function syncCodeLines(code: HTMLElement, previous: CodeLines | null, next: CodeLines): void {
  if (!previous) {
    code.innerHTML = codeBlockHtml(next).__html;
    return;
  }
  const kept = Math.min(previous.length, next.length, code.children.length);
  for (let index = 0; index < kept; index += 1) {
    if (next[index] === previous[index]) continue;
    const html = codeLineInnerHtml(next[index]);
    if (html !== codeLineInnerHtml(previous[index])) code.children[index].innerHTML = html;
  }
  while (code.children.length > next.length) code.lastElementChild?.remove();
  if (next.length > kept) {
    const added = document.createElement('template');
    added.innerHTML = next.slice(kept).map(codeLineHtml).join('');
    code.append(added.content);
  }
}
