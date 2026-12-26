import type { HighlightToken } from 'streamdown';

export const CODE_LINE_CLASS = 'block w-max max-w-full before:content-[counter(line)] before:[counter-increment:line]';

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
const escapeAttribute = (text: string): string => escapeHtml(text).replace(/"/g, '&quot;');
const attributeName = (name: string): string => (name === 'tabIndex' ? 'tabindex' : name === 'className' ? 'class' : name);
const cssName = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const tokenHtml = (token: HighlightToken): string => {
  const declarations = Object.entries({ ...token.htmlStyle, color: token.color, backgroundColor: token.bgColor })
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([name, value]) => `${cssName(name)}: ${String(value)};`);
  const attributes = Object.entries(token.htmlAttrs ?? {})
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => ` ${attributeName(name)}="${escapeAttribute(String(value))}"`);
  const style = declarations.length > 0 ? ` style="${escapeAttribute(declarations.join(' '))}"` : '';
  return `<span${style}${attributes.join('')}>${escapeHtml(token.content)}</span>`;
};

export const codeLineInnerHtml = (tokens: HighlightToken[]): string => {
  const empty = tokens.length === 0 || (tokens.length === 1 && tokens[0].content === '');
  return empty ? '\n' : tokens.map(tokenHtml).join('');
};

export const codeLineHtml = (tokens: HighlightToken[]): string => `<span class="${CODE_LINE_CLASS}">${codeLineInnerHtml(tokens)}</span>`;

const settledCodeHtml = new WeakMap<HighlightToken[][], { __html: string }>();

export const codeBlockHtml = (lines: HighlightToken[][]): { __html: string } => {
  let html = settledCodeHtml.get(lines);
  if (!html) {
    html = { __html: lines.map(codeLineHtml).join('') };
    settledCodeHtml.set(lines, html);
  }
  return html;
};

