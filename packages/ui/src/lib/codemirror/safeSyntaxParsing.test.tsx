import { expect, test } from 'bun:test';
import { toggleLineComment } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { DocInput, Language } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { CodeMirrorEditor } from '@/components/ui/CodeMirrorEditor';
import { readDocumentSymbols } from './documentSymbols';

type Failure = 'start' | 'advance';

function brokenLanguage(failure: Failure) {
  const { language } = javascript();
  const parser = language.parser;
  const crash = () => { throw new TypeError("Cannot read properties of undefined (reading 'isAnonymous')"); };
  return new Language(language.data, {
    createParse: (...args) => parser.createParse(...args),
    parse: (...args) => parser.parse(...args),
    startParse(...args) {
      const [input] = args;
      const source = input instanceof DocInput ? input.read(0, input.length) : String(input);
      const parsing = parser.startParse(...args);
      if (!source.includes('broken')) return parsing;
      if (failure === 'start') return crash();
      return {
        get parsedPos() { return parsing.parsedPos; },
        get stoppedAt() { return parsing.stoppedAt; },
        stopAt: (position) => parsing.stopAt(position),
        advance: crash,
      };
    },
  });
}

async function expectEditableAfterFailure(phase: 'open' | 'reconfigure' | 'edit') {
  const browser = new Window();
  const globals = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    MutationObserver: browser.MutationObserver,
    ResizeObserver: browser.ResizeObserver,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    getComputedStyle: browser.getComputedStyle.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const initial = phase === 'edit' ? 'function good() {}' : 'function broken() {}';
  const failingExtensions = [brokenLanguage(phase === 'reconfigure' ? 'start' : 'advance')];
  const changes: string[] = [];
  const mounted: EditorView[] = [];
  const render = (extensions: React.ComponentProps<typeof CodeMirrorEditor>['extensions']) => (
    <CodeMirrorEditor
      value={initial}
      extensions={extensions}
      onChange={(value) => changes.push(value)}
      onViewReady={(view) => mounted.push(view)}
    />
  );
  try {
    await act(async () => root.render(render(phase === 'reconfigure' ? [javascript()] : failingExtensions)));
    const view = mounted[0];
    if (!view) throw new Error('Editor did not mount');
    expect(view.state.doc.toString()).toBe(initial);
    if (phase !== 'open') {
      expect(readDocumentSymbols(view.state).map(({ name }) => name)).toEqual([phase === 'edit' ? 'good' : 'broken']);
    }
    if (phase === 'reconfigure') await act(async () => root.render(render(failingExtensions)));
    const from = phase === 'edit' ? initial.indexOf('good') : initial.length;
    const to = phase === 'edit' ? from + 'good'.length : from;
    const insert = phase === 'edit' ? 'broken' : '\n// draft';
    const edited = initial.slice(0, from) + insert + initial.slice(to);
    await act(async () => view.dispatch({ changes: { from, to, insert } }));
    expect(mounted).toEqual([view]);
    expect(view.state.doc.toString()).toBe(edited);
    expect(changes).toEqual([edited]);
    expect(readDocumentSymbols(view.state)).toEqual([]);

    await act(async () => expect(toggleLineComment(view)).toBe(true));
    expect(view.state.doc.toString()).toBe(`// ${edited}`);
    await act(async () => expect(toggleLineComment(view)).toBe(true));
    expect(view.state.doc.toString()).toBe(edited);

    const broken = edited.indexOf('broken');
    const recovered = edited.replace('broken', 'recovered');
    await act(async () => view.dispatch({
      changes: { from: broken, to: broken + 'broken'.length, insert: 'recovered' },
    }));
    expect(mounted).toEqual([view]);
    expect(view.state.doc.toString()).toBe(recovered);
    expect(changes).toEqual([edited, `// ${edited}`, edited, recovered]);
    expect(readDocumentSymbols(view.state).map(({ name }) => name)).toEqual(['recovered']);
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

for (const phase of ['open', 'reconfigure', 'edit'] as const) {
  test(`keeps the document editable after a parse failure on ${phase}`, () => expectEditableAfterFailure(phase));
}
