import { afterAll, describe, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { parseGuestCatalogJson } from '@/lib/guests/parse';
import { collectExtensionBlocks } from './catalog';

const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, { window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage, HTMLElement: browser.HTMLElement,
  Element: browser.Element, Node: browser.Node, Text: browser.Text, SVGElement: browser.SVGElement,
  customElements: browser.customElements, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  ResizeObserver: browser.ResizeObserver, IntersectionObserver: browser.IntersectionObserver,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });

type Answer = (name: string, text: string) => Promise<void>;
let frameAnswer: Answer | null = null;
let frameAnswered: string | null = null;
let frameArgs: Record<string, string> | null = null;
const chart = { guestId: 'desk', guestName: 'Desk', name: 'DeskChart', description: 'A chart', args: ['title', 'values'], entry: 'chart.html', height: 100, answers: false };
const machineCatalog = parseGuestCatalogJson(JSON.stringify({ guests: [{
  id: 'viz', name: 'Viz', icon: 'apps', capabilities: { requested: [], granted: [] },
  blocks: [{ name: 'DeskDiagram', description: 'A diagram', args: ['spec'], jsonArgs: ['spec'], entry: 'diagram.html' }],
}] }));
const blocks = collectExtensionBlocks([
  chart,
  ...(machineCatalog?.guests.flatMap((guest) => (guest.blocks ?? []).map((block) => ({
    ...block, guestId: guest.id, nodeId: 'a1b2c3d4e5f6',
  }))) ?? []),
]);
let unread: string | null = null;
mock.module('./useExtensionBlocks', () => ({ useExtensionBlocks: () => ({ blocks: unread ? new Map() : blocks, unread }) }));
// The real frame needs a browser; these tests are about what the block does with its answer.
mock.module('./ExtensionBlockFrame', () => ({
  ExtensionBlockFrame: ({ answer, answered, args }: { answer: Answer; answered: string | null; args: Record<string, string> }) => {
    frameAnswer = answer;
    frameAnswered = answered;
    frameArgs = args;
    return null;
  },
}));

const { UiBlock } = await import('./UiBlock');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');

type Host = React.ComponentProps<typeof UiBlock>['host'];

const container = document.createElement('div');
document.body.append(container);
const root = createRoot(container);
afterAll(async () => { await act(() => root.unmount()); browser.happyDOM.abort(); globalThis.fetch = realFetch; });

// SAFETY: UiBlock reads only `currentTheme` from the theme system.
const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;
const SOURCE = 'root = Stack([chart])\nchart = DeskChart("Sales")';
let drawn = 0;
const draw = (host: Host, source = SOURCE) => act(() => root.render(
  <I18nProvider>
    <ThemeSystemContext.Provider value={themeSystem}>
      <UiBlock key={drawn++} source={source} complete host={host} />
    </ThemeSystemContext.Provider>
  </I18nProvider>,
));
const answer = (text: string) => {
  if (!frameAnswer) throw new Error('The frame did not mount');
  return frameAnswer('DeskChart', text);
};

describe('a block of a machine that has not said what it has', () => {
  test('says so instead of failing the block, and keeps the parts it can draw', async () => {
    unread = 'Workshop is offline';
    const reported: string[][] = [];
    await act(() => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeSystem}>
          <UiBlock key="unread" source={SOURCE} complete host={{ kind: 'page', answered: null, submit: async () => {} }} onNotDrawn={(errors) => reported.push(errors)} />
        </ThemeSystemContext.Provider>
      </I18nProvider>,
    ));
    expect(container.textContent).toContain('Workshop is offline');
    expect(container.textContent).not.toContain('could not be drawn');
    expect(reported).toEqual([]);
    await draw({ kind: 'reply', answered: null, submit: async () => {} }, 'root = Stack([chart, badge])\nchart = DeskChart("Sales")\nbadge = Badge("Ready")');
    expect(container.textContent).toContain('Ready');
    expect(container.textContent).toContain('Workshop is offline');
    unread = null;
  });

  test('a drawn acknowledgement waits for the catalog of a block it could already parse', async () => {
    unread = 'Workshop is offline';
    let drawnCount = 0;
    const source = 'root = Stack([badge])\nbadge = Badge("Ready")';
    const view = () => (
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeSystem}>
          <UiBlock key="draw-ack" source={source} complete host={{ kind: 'page', answered: null, submit: async () => {} }} onDrawn={() => { drawnCount += 1; }} />
        </ThemeSystemContext.Provider>
      </I18nProvider>
    );
    await act(() => root.render(view()));
    expect(drawnCount).toBe(0);
    unread = null;
    await act(() => root.render(view()));
    expect(drawnCount).toBe(1);
  });
});

describe('a page with an extension frame', () => {
  const send = () => [...container.querySelectorAll('button')].some((button) => button.textContent === 'Send');

  test('gets a Send button unless the frame answers', async () => {
    await draw({ kind: 'page', answered: null, submit: async () => {} });
    expect(send()).toBe(true);
    chart.answers = true;
    await draw({ kind: 'page', answered: null, submit: async () => {} });
    expect(send()).toBe(false);
    chart.answers = false;
  });
});

describe('the arguments a frame receives', () => {
  const host: Host = { kind: 'page', answered: null, submit: async () => {} };

  test('a string arrives as written', async () => {
    await draw(host, 'root = Stack([DeskChart("Sales", "3,5,8")])');
    expect(frameArgs).toEqual({ title: 'Sales', values: '3,5,8' });
  });

  test('a machine block accepts objects or JSON text from its catalog declaration', async () => {
    const spec = '{"direction":"row","nodes":[{"id":"a","label":"A"}],"edges":[]}';
    for (const argument of ['{direction: "row", nodes: [{id: "a", label: "A"}], edges: []}', JSON.stringify(spec)]) {
      frameArgs = null;
      await draw(host, `root = Stack([DeskDiagram(${argument})])`);
      expect(frameArgs).toEqual({ spec });
    }
  });

  test('a JSON workflow keeps its steps, even beside a broken component in a reply', async () => {
    const spec = '{"steps":[{"type":"custom_action","name":"Deploy"}]}';
    const diagram = 'DeskDiagram({steps: [{type: "custom_action", name: "Deploy"}]})';
    for (const [target, source] of [
      [host, `root = Stack([${diagram}])`],
      [host, `root = Stack([DeskDiagram(${JSON.stringify(spec)})])`],
      [{ kind: 'reply', answered: null, submit: async () => {} }, `root = Stack([Text(1), ${diagram}])`],
    ] satisfies [Host, string][]) {
      frameArgs = null;
      await draw(target, source);
      expect(frameArgs).toEqual({ spec });
    }
  });
});

describe('a note on a frame that answers', () => {
  const writeNote = async (text: string) => {
    const add = [...container.querySelectorAll('button')].find((button) => button.textContent?.toLowerCase().includes('note'));
    if (!add) throw new Error('Expected the note button');
    await act(async () => add.click());
    const field = container.querySelector('textarea');
    if (!field) throw new Error('Expected the note field');
    // SAFETY: React keeps a textarea's props under this key, onChange among them.
    // happy-dom's textarea does not reach React's change tracking, so the handler is called directly.
    const handlers = Object.entries(field).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
    await act(async () => handlers.onChange({ target: { value: text } }));
  };
  const answering = async (run: () => Promise<void>) => {
    chart.answers = true;
    await run();
    chart.answers = false;
  };

  test('goes out with the frame\'s answer in a reply', () => answering(async () => {
    const sent: Array<{ picks: unknown[] }> = [];
    await draw({ kind: 'reply', answered: null, submit: async (data) => { sent.push(data); } });
    await writeNote('only this week');
    await act(async () => { await answer('Yes'); });
    expect(sent[0].picks).toEqual([{ button: 'Yes', value: 'DeskChart', note: 'only this week' }]);
  }));

  test('is an answer on its own in a reply, and the frame hears it', () => answering(async () => {
    const sent: Array<{ picks: unknown[] }> = [];
    await draw({ kind: 'reply', answered: null, submit: async (data) => { sent.push(data); } });
    await writeNote('none of these');
    const send = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Send');
    if (!send) throw new Error('Expected a Send button');
    await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }));
    try {
      expect(send.disabled).toBe(true);
      await act(async () => send.click());
      expect(sent).toEqual([]);
    } finally {
      await act(async () => useConnectionRecoveryStore.setState({ actionsUnavailable: false }));
    }
    expect(sent).toEqual([]);
    expect(send.disabled).toBe(false);
    await act(async () => send.click());
    expect(sent[0].picks).toEqual([{ value: 'DeskChart', note: 'none of these' }]);
    expect(frameAnswered).toBe('none of these');
  }));

  test('goes out with a form that shares the block, and one Send stays', () => answering(async () => {
    const sent: Array<{ picks: unknown[] }> = [];
    const source = 'root = Stack([chart, field])\nchart = DeskChart("Sales")\nfield = Input("name", "Name")';
    await draw({ kind: 'reply', answered: null, submit: async (data) => { sent.push(data); } }, source);
    await writeNote('with a note');
    const sends = [...container.querySelectorAll('button')].filter((button) => button.textContent === 'Send');
    expect(sends).toHaveLength(1);
    await act(async () => sends[0]?.click());
    expect(sent[0].picks).toEqual([{ value: 'DeskChart', note: 'with a note' }]);
  }));

  test('goes out when a button finishes the block', () => answering(async () => {
    const sent: Array<{ picks: unknown[] }> = [];
    const source = 'root = Stack([chart, go])\nchart = DeskChart("Sales")\ngo = Button("Go")';
    await draw({ kind: 'reply', answered: null, submit: async (data) => { sent.push(data); } }, source);
    await writeNote('with a note');
    const go = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Go');
    if (!go) throw new Error('Expected the Go button');
    await act(async () => go.click());
    expect(sent[0].picks).toEqual([{ value: 'DeskChart', note: 'with a note' }, { button: 'Go' }]);
  }));

  test('is an answer on its own on a page', () => answering(async () => {
    const sent: Array<{ data: { note?: string } }> = [];
    await draw({ kind: 'page', answered: null, submit: async (data) => { sent.push(data); } });
    await writeNote('none of these');
    const send = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Send');
    if (!send) throw new Error('Expected a Send button');
    await act(async () => send.click());
    expect(sent[0].data.note).toBe('none of these');
  }));

  test('stays under the block while it is written on a form that ends with Tabs', () => answering(async () => {
    const source = 'root = Stack([tabs])\ntabs = Tabs([Tab("Chart", [chart]), Tab("Why", [Input("why", "Why?")])])\nchart = DeskChart("Sales")';
    await draw({ kind: 'page', answered: null, submit: async () => {} }, source);
    await writeNote('none of these');
    expect(container.querySelector('.oc-box textarea')).toBeNull();
    expect(container.querySelector('textarea')?.value).toBe('none of these');
  }));

  test('a reloaded reply shows the note it sent', () => answering(async () => {
    await draw({ kind: 'reply', answered: { picks: [{ value: 'DeskChart', note: 'kept' }], values: {}, skipped: [] }, submit: async () => {} });
    expect(container.querySelector('textarea')?.value).toBe('kept');
    expect(frameAnswered).toBe('kept');
  }));
});

describe('an answer from an extension frame', () => {
  test('two answers at once send one', async () => {
    const sent: unknown[] = [];
    let finish = () => {};
    await draw({ kind: 'reply', answered: null, submit: (data) => {
      sent.push(data);
      return new Promise<void>((resolve) => { finish = resolve; });
    } });
    const first = answer('Yes');
    const second = answer('No');
    await expect(second).rejects.toThrow('cannot take an answer');
    await act(async () => { finish(); await first; });
    expect(sent).toHaveLength(1);
    expect(frameAnswered).toBe('Yes');
    await expect(answer('Again')).rejects.toThrow('cannot take an answer');
  });

  test('a failed answer can be sent again', async () => {
    let attempts = 0;
    await draw({ kind: 'reply', answered: null, submit: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
    } });
    await act(async () => { await expect(answer('Yes')).rejects.toThrow('did not reach'); });
    await act(async () => { await answer('Yes'); });
    expect(attempts).toBe(2);
  });

  test('a failed answer says so while the frame can answer again', async () => {
    chart.answers = true;
    const fail = async () => { throw new Error('offline'); };
    await draw({ kind: 'reply', answered: null, submit: fail });
    await act(async () => { await expect(answer('Yes')).rejects.toThrow('did not reach'); });
    expect(container.textContent).toContain('Not sent. Try again.');
    await draw({ kind: 'reply', answered: null, submit: fail }, 'root = Stack([chart, field])\nchart = DeskChart("Sales")\nfield = Input("name", "Name")');
    await act(async () => { await expect(answer('Yes')).rejects.toThrow('did not reach'); });
    expect(container.textContent).toContain('Not sent. Try again.');
    chart.answers = false;
  });

  test('in a reply it answers for the whole block, and a card nobody answered stays skipped', async () => {
    const sent: Array<{ picks: unknown[]; skipped: string[] }> = [];
    const source = 'root = Stack([chart, c])\nchart = DeskChart("Sales")\nc = Card("Ship", [Button("Go", "primary", "ship")])';
    await draw({ kind: 'reply', answered: null, submit: async (data) => { sent.push(data); } }, source);
    await act(async () => { await answer('Yes'); });
    expect(sent[0].picks).toEqual([{ button: 'Yes', value: 'DeskChart' }]);
    expect(sent[0].skipped).toEqual(['Ship']);
  });

  test('on a page it keeps the note the user wrote', async () => {
    const sent: Array<{ summary: string; data: { button?: string; note?: string } }> = [];
    await draw({ kind: 'page', answered: null, submit: async (data) => { sent.push(data); } });
    const add = [...container.querySelectorAll('button')].find((button) => button.textContent?.toLowerCase().includes('note'));
    if (!add) throw new Error('Expected the note button');
    await act(async () => add.click());
    const field = container.querySelector('textarea');
    if (!field) throw new Error('Expected the note field');
    // SAFETY: React keeps a textarea's props under this key, onChange among them.
    // happy-dom's textarea does not reach React's change tracking, so the handler is called directly.
    const handlers = Object.entries(field).find(([key]) => key.startsWith('__reactProps'))?.[1] as { onChange: (event: { target: { value: string } }) => void };
    await act(async () => handlers.onChange({ target: { value: 'only this week' } }));
    await act(async () => { await answer('Yes'); });
    expect(sent[0].data).toMatchObject({ button: 'Yes', note: 'only this week' });
    expect(sent[0].summary).toContain('only this week');
  });
});
