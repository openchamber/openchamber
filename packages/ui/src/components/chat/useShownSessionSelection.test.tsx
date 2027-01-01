import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useShownSessionSelection } from './useShownSessionSelection';

type Selection = { sessionId: string | null; directory: string | null };

const globals = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;

beforeEach(() => {
  const dom = new Window({ url: 'http://selection.test' });
  const values = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of globals) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: values[name] });
  }
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  for (const name of globals) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const renderShown = (steps: Selection[]): Selection[] => {
  const rendered: Selection[] = [];
  const Probe = ({ target }: { target: Selection }) => {
    const { sessionId, directory } = useShownSessionSelection(target);
    rendered.push({ sessionId, directory });
    return null;
  };
  for (const target of steps) {
    act(() => root.render(<Probe target={target} />));
  }
  return rendered;
};

const renderSelections = (steps: Selection[]): Array<string | null> =>
  renderShown(steps).map((selection) => selection.sessionId);

test('a session arriving from nothing renders at once', () => {
  const rendered = renderSelections([
    { sessionId: null, directory: null },
    { sessionId: 'ses_new', directory: '/repo' },
  ]);

  // The submitted draft's session replaces the empty selection in the same
  // commit; a lagging null here unmounted the whole chat column.
  expect(rendered.slice(1).every((sessionId) => sessionId === 'ses_new')).toBe(true);
});

test('switching between sessions still shows the previous one first', () => {
  const rendered = renderSelections([
    { sessionId: 'ses_a', directory: '/repo' },
    { sessionId: 'ses_b', directory: '/repo' },
  ]);

  expect(rendered).toEqual(['ses_a', 'ses_a', 'ses_b']);
});

test('a session whose panels differ renders in the commit that selects it', () => {
  const rendered: Array<string | null> = [];
  const movesPanels = (shown: Selection, target: Selection) => shown.directory !== target.directory;
  const Probe = ({ target }: { target: Selection }) => {
    rendered.push(useShownSessionSelection(target, false, movesPanels).sessionId);
    return null;
  };
  act(() => root.render(<Probe target={{ sessionId: 'ses_a', directory: '/repo' }} />));
  act(() => root.render(<Probe target={{ sessionId: 'ses_b', directory: '/other' }} />));

  // The panel follows the live session; a lagging chat stood beside it for several frames.
  expect(rendered.slice(1).every((sessionId) => sessionId === 'ses_b')).toBe(true);
});

test('a session moved to another directory renders there at once', () => {
  const rendered = renderShown([
    { sessionId: 'ses_a', directory: '/repo/worktree' },
    { sessionId: 'ses_a', directory: '/repo' },
  ]);

  // The move already emptied the old directory's store; a commit still naming
  // it had the chat read the session back into the directory it left.
  expect(rendered.slice(1).every((shown) => shown.sessionId === 'ses_a' && shown.directory === '/repo')).toBe(true);
});

const renderIntoDraft = (session: Selection, draft: Selection): Selection[] => {
  const rendered: Selection[] = [];
  const Probe = ({ target, opensDraft }: { target: Selection; opensDraft: boolean }) => {
    const { sessionId, directory } = useShownSessionSelection(target, opensDraft);
    rendered.push({ sessionId, directory });
    return null;
  };
  act(() => root.render(<Probe target={session} opensDraft={false} />));
  act(() => root.render(<Probe target={draft} opensDraft />));
  return rendered;
};

test('a session left for a new-session draft is dropped at once', () => {
  const rendered = renderIntoDraft(
    { sessionId: 'ses_a', directory: '/repo' },
    { sessionId: null, directory: null },
  );

  // A draft has nothing to load. A commit still naming ses_a had the composer
  // build its draft identity from that session, so a dictation started in that
  // window recorded the previous session as its origin (#6927).
  expect(rendered.slice(1).every((shown) => shown.sessionId === null)).toBe(true);
});
