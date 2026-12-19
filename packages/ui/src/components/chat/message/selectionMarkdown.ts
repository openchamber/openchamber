import { getMarkdownSelectionText, serializeRenderedMarkdown } from '../markdown/selectionMarkdown';
import { cloneSelectionAncestor, cloneSelectionContent } from '../markdown/selectionRange';
import { renderedDiffHost } from './selectionOwner';

const normalizeLineBreaks = (value: string): string => value.replace(/\r\n?/g, '\n');
const isElement = (node: Node | null): node is Element => node?.nodeType === 1;
export const trimSelectionValue = (value: string): string => normalizeLineBreaks(value).trim();

export const formatCodeSelectionMarkdown = (code: string, language = ''): string => {
  const normalizedCode = normalizeLineBreaks(code).replace(/\n$/, '');
  const longestBacktickRun = Math.max(0, ...Array.from(normalizedCode.matchAll(/`+/g), (match) => match[0].length));
  const fence = '`'.repeat(Math.max(3, longestBacktickRun + 1));
  return `${fence}${language}\n${normalizedCode}\n${fence}`;
};

export const rangeToMarkdown = (range: Range, plainText: string, selectionRange = range): string => {
  if (renderedDiffHost(selectionRange.commonAncestorContainer)) {
    return formatCodeSelectionMarkdown(plainText, 'diff');
  }
  const start = isElement(range.startContainer) ? range.startContainer : range.startContainer.parentElement;
  // A collapsed range with selected text stands for a shadow selection the browser did not expose.
  if (range.collapsed && trimSelectionValue(plainText)) {
    return start?.closest('[data-streamdown="code-block-body"][data-language="diff"]')
      ? formatCodeSelectionMarkdown(plainText, 'diff')
      : trimSelectionValue(plainText);
  }
  const markdown = getMarkdownSelectionText(range);
  if (markdown !== null) return markdown;
  const fragment = cloneSelectionContent(range);
  const card = start?.closest('[data-streamdown="code-block"]') ?? start?.closest('pre');
  if (card?.contains(range.endContainer)) {
    let current: Node | null = range.commonAncestorContainer;
    if (current.nodeType === 3) current = current.parentNode;
    while (isElement(current)) {
      const shell = cloneSelectionAncestor(range, current);
      shell.appendChild(fragment);
      fragment.replaceChildren(shell);
      if (current === card) break;
      current = current.parentNode;
    }
  }
  return serializeRenderedMarkdown(fragment) || trimSelectionValue(plainText);
};

export const wrapMarkdownSelectionForChat = (markdown: string): string => {
  const longestBacktickRun = Math.max(0, ...Array.from(markdown.matchAll(/`+/g), (match) => match[0].length));
  const fence = '`'.repeat(Math.max(3, longestBacktickRun + 1));
  return `${fence}md\n${markdown}\n${fence}`;
};
