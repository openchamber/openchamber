import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HighlightToken } from 'streamdown';

import { CODE_LINE_CLASS, codeBlockHtml } from './codeBlockHtml';

// What the streaming code path renders for the same lines, element per token.
const reactLines = (lines: HighlightToken[][]) => renderToStaticMarkup(
  <>
    {lines.map((tokens, line) => {
      const empty = tokens.length === 0 || (tokens.length === 1 && tokens[0].content === '');
      return (
        <span key={line} className={CODE_LINE_CLASS}>
          {empty ? '\n' : tokens.map((token, index) => (
            <span key={index} style={{ ...token.htmlStyle, color: token.color, backgroundColor: token.bgColor }} {...token.htmlAttrs}>{token.content}</span>
          ))}
        </span>
      );
    })}
  </>,
);

const styleOf = (style: string | null): Record<string, string> => Object.fromEntries(
  (style ?? '').split(';').map((part) => part.trim()).filter(Boolean).map((declaration) => {
    const colon = declaration.indexOf(':');
    return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()];
  }),
);

// Every element in document order: tag, attributes, parsed style and own text.
const parse = (html: string) => {
  const window = new Window();
  const host = window.document.createElement('code');
  host.innerHTML = html;
  const elements = Array.from(host.querySelectorAll('*')).map((element) => ({
    tag: element.tagName,
    attributes: Array.from(element.attributes).filter((attribute) => attribute.name !== 'style').map((attribute) => [attribute.name, attribute.value]),
    style: styleOf(element.getAttribute('style')),
    text: element.children.length === 0 ? element.textContent : null,
  }));
  void window.happyDOM.close();
  return elements;
};

describe('codeBlockHtml', () => {
  test('builds the markup the element-per-token rendering builds', () => {
    const italic = { fontStyle: 'italic' };
    const lines: HighlightToken[][] = [
      [{ content: 'const ', color: 'var(--md-syntax-keyword)', offset: 0 }, { content: 'a <b> & "c"', color: 'var(--md-syntax-string)', htmlStyle: italic, offset: 6 }],
      [{ content: '', offset: 0 }],
      [{ content: 'src/app.ts', color: 'var(--md-syntax-variable)', bgColor: 'var(--md-bg)', offset: 0, htmlAttrs: { 'data-openchamber-file-link': 'true', 'data-openchamber-file-path': '/x/"q"&y', role: 'button', tabIndex: '0' } }],
      [],
    ];
    expect(parse(codeBlockHtml(lines).__html)).toEqual(parse(reactLines(lines)));
  });

  test('builds a block once per highlight result', () => {
    const lines: HighlightToken[][] = [[{ content: 'x', offset: 0 }]];
    expect(codeBlockHtml(lines)).toBe(codeBlockHtml(lines));
  });
});
