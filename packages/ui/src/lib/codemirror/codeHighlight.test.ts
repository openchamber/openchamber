import { afterAll, afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import { codeToTokens } from '@pierre/highlights';

import { getCodeTokenTheme } from '@/lib/shiki/appThemeRegistry';
import { themes } from '@/lib/theme/themes';
import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { MAX_HIGHLIGHTED_LINE_LENGTH, loadHighlights } from '@/components/chat/markdown/highlightsEngine';

const dom = new Window();
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  MutationObserver: dom.MutationObserver,
  Node: dom.Node,
  HTMLElement: dom.HTMLElement,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
});

const { EditorView } = await import('@codemirror/view');
const { codeHighlightExtension } = await import('./codeHighlight');

const theme = getCodeTokenTheme(themes[0]).zed;
const views: InstanceType<typeof EditorView>[] = [];
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  jest.useRealTimers();
});
afterAll(() => dom.happyDOM.close());

/** The color each character is painted with, per line. */
const paintedColors = (view: InstanceType<typeof EditorView>): string[][] =>
  Array.from(view.contentDOM.querySelectorAll('.cm-line'), (line) => {
    const colors: string[] = [];
    const walk = (node: Node, color: string) => {
      if (node.nodeType === 3) {
        for (let i = 0; i < (node.textContent ?? '').length; i += 1) colors.push(color);
        return;
      }
      const style = node instanceof HTMLElement ? node.getAttribute('style') ?? '' : '';
      const own = /color:\s*([^;]+)/.exec(style)?.[1] ?? color;
      node.childNodes.forEach((child) => walk(child, own));
    };
    walk(line, '');
    return colors;
  });

/** What one full pass over the document would paint. */
const expectedColors = (code: string): string[][] =>
  codeToTokens(code, { lang: 'typescript', theme }).tokens.map((line) =>
    line.flatMap((token) => Array.from({ length: token.content.length }, () => token.color ?? '')));

test('Blood edits carry multiline string state across editor lines', async () => {
  const language = getLanguageFromExtension('clipboard.blood');
  if (language !== 'blood') throw new Error('Expected Blood');
  const view = new EditorView({
    doc: 'let s = "first\nsecond"; let x = 1',
    extensions: [codeHighlightExtension({ language, theme })],
    parent: document.body,
  });
  views.push(view);
  await loadHighlights();
  jest.advanceTimersByTime(20);
  const [first, second] = paintedColors(view);
  expect(first[9]).toBeTruthy();
  expect(second[0]).toBe(first[9]);
  expect(second[9]).toBe(first[0]);
  expect(second[0]).not.toBe(second[9]);
  view.dispatch({ changes: { from: 8, to: 9 } });
  expect(paintedColors(view)[1][9]).toBe(first[9]);
});

test('incremental colors match a full pass after typing and multi-range edits', async () => {
  const view = new EditorView({
    doc: 'const a = 1;\nlet b = "x";\n',
    extensions: [codeHighlightExtension({ language: 'typescript', theme })],
    parent: document.body,
  });
  views.push(view);
  await loadHighlights();
  jest.advanceTimersByTime(20);
  expect(paintedColors(view)).toEqual(expectedColors(view.state.doc.toString()));
  expect(paintedColors(view)[0].some(Boolean)).toBe(true);

  // An unterminated comment recolors every line below it.
  view.dispatch({ changes: { from: 0, insert: '/* ' } });
  expect(paintedColors(view)).toEqual(expectedColors(view.state.doc.toString()));

  view.dispatch({ changes: [{ from: 0, to: 3 }, { from: view.state.doc.length, insert: '// end\nconst c = `t`;' }] });
  expect(paintedColors(view)).toEqual(expectedColors(view.state.doc.toString()));
});

test('a line at the highlight limit keeps its text but loses syntax colors, shorter lines keep theirs', async () => {
  const longLine = `const x = "${'a'.repeat(MAX_HIGHLIGHTED_LINE_LENGTH - 13)}";`;
  const view = new EditorView({
    doc: `const a = 1;\n${longLine}`,
    extensions: [codeHighlightExtension({ language: 'typescript', theme })],
    parent: document.body,
  });
  views.push(view);
  await loadHighlights();
  jest.advanceTimersByTime(20);

  const [short, long] = paintedColors(view);
  expect(short).toEqual(expectedColors('const a = 1;')[0]);
  expect(long).toHaveLength(MAX_HIGHLIGHTED_LINE_LENGTH);
  expect(new Set(long).size).toBe(1);
});
