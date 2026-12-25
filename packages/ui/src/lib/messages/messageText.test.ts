import { describe, expect, test } from 'bun:test';

import type { Part } from '@/lib/opencode/model';
import { assistantTextSegments, flattenAssistantTextParts } from './messageText';

// Regression tests for https://github.com/openchamber/openchamber/issues/2867
//
// `flattenAssistantTextParts` used to collapse every blank line into a single
// `\n`. Markdown block structure (paragraphs, lists, fenced code blocks)
// requires a blank line (`\n\n`); a single `\n` is a CommonMark soft break.
// `ChatMessage.tsx`'s `handleCopyMessage` feeds the flattened string into
// `copyMarkdownToClipboard`, which writes it to `text/plain`, `text/markdown`
// and its markdown-rendered HTML into `text/html`.

const basePart = (overrides: Record<string, unknown>): Part =>
  ({
    id: 'p1',
    sessionID: 's',
    messageID: 'm',
    type: 'text',
    text: '',
    ...overrides,
  }) as Part;

const makeParts = (texts: string[]): Part[] =>
  texts.map((text, index) => basePart({ id: `p${index}`, text }));

describe('flattenAssistantTextParts', () => {
  const parts = makeParts([
    '第一段',
    '第二段',
    '```js\nconsole.log(1)\n```',
    '第三段',
    '- item 1\n- item 2',
  ]);

  test('blank lines between paragraphs/code blocks/lists are preserved', () => {
    expect(flattenAssistantTextParts(parts)).toBe(
      '第一段\n\n第二段\n\n```js\nconsole.log(1)\n```\n\n第三段\n\n- item 1\n- item 2',
    );
  });

  test('internal blank-line runs are preserved', () => {
    const text = 'a\n\n\n\nb\n \n \nd';
    expect(flattenAssistantTextParts(makeParts([text]))).toBe(text);
  });

  test('multiple blank lines inside a fenced code block are preserved', () => {
    const fenced = '```js\na\n\n\nb\n```';
    expect(flattenAssistantTextParts(makeParts([fenced]))).toBe(fenced);
  });

  test('empty and whitespace-only parts are dropped', () => {
    expect(flattenAssistantTextParts([])).toBe('');
    expect(flattenAssistantTextParts(makeParts(['', '   ', '\n']))).toBe('');
  });
});

describe('assistantTextSegments', () => {
  test('keeps each text part as its own trimmed segment, in order, without tools or blanks', () => {
    const tool: Part = {
      type: 'tool', tool: 'glob', id: 't1', callID: 't1', sessionID: 's', messageID: 'm',
      state: { status: 'completed', input: { pattern: '*.md' }, output: 'README.md', metadata: {}, time: { start: 1, end: 2 } },
    };
    const parts: Part[] = [
      ...makeParts(['  Looking at the files.\n']),
      tool,
      ...makeParts(['   ', '```ts\nconst a = 1\n```']),
    ];
    expect(assistantTextSegments(parts)).toEqual(['Looking at the files.', '```ts\nconst a = 1\n```']);
  });
});
