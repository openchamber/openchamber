import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useCallback, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// The app loads sync-context before the wait sync it reaches through host-session-status-seed.
import '@/sync/sync-context';
import { I18nProvider } from '@/lib/i18n';
import { applyExtensionWaits, resetExtensionWaitsForRuntimeSwitch, type ExtensionWait } from '@/sync/extension-waits';
import { Registry } from './composer/ui/activityDisclosure';
import type { RegisterActivity } from './composer/ui/SessionActivity';
import { ExtensionWaitStrip } from './ExtensionWaitStrip';

const wait = (waitId: string, title: string, extra: Partial<ExtensionWait> = {}): ExtensionWait => ({
  waitId, sessionID: 'ses_a', directory: '/repo', source: 'wait-kit/reply', extension: 'Wait Kit',
  title, label: null, startedAt: 1, status: 'waiting', ...extra,
});

describe('ExtensionWaitStrip', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    windowInstance = new Window();
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      PointerEvent: windowInstance.PointerEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    resetExtensionWaitsForRuntimeSwitch();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root.render(<I18nProvider><ExtensionWaitStrip sessionId="ses_a" /></I18nProvider>);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await windowInstance.happyDOM.close();
    resetExtensionWaitsForRuntimeSwitch();
  });

  const buttonLabels = (scope: Element | null | undefined) => [...(scope?.querySelectorAll('button') ?? [])].map((button) => button.textContent);

  test('one wait is a plain row with nothing to open', async () => {
    await act(async () => applyExtensionWaits(1, 'ses_a', [wait('w1', 'Deploy')]));
    expect(host.textContent).toContain('Waiting on Deploy · Wait Kit');
    expect(host.querySelector('button[aria-expanded]')).toBeNull();
    expect(buttonLabels(host)).toEqual(['Stop waiting']);
  });

  test('a wait in the activity card hides "Waiting on" from view only', async () => {
    const Card = () => {
      const [content, setContent] = useState<ReactNode>(null);
      const register = useCallback<RegisterActivity>((item) => {
        setContent(item.children);
        return () => {};
      }, []);
      return <Registry.Provider value={register}><ExtensionWaitStrip sessionId="ses_a" />{content}</Registry.Provider>;
    };
    const text = () => host.querySelector('bdi')?.parentElement;
    await act(async () => applyExtensionWaits(1, 'ses_a', [wait('w1', 'Deploy')]));
    expect(text()?.querySelector('.sr-only')).toBeNull();
    await act(async () => root.render(<I18nProvider><Card /></I18nProvider>));
    expect(text()?.textContent).toBe('Waiting on Deploy · Wait Kit');
    expect(text()?.closest('[aria-hidden]')).toBeNull();
    expect(text()?.querySelector('[aria-hidden]')).toBeNull();
    expect(text()?.querySelector('.sr-only')?.textContent).toBe('Waiting on ');
  });

  test('a label the extension updates in a later event reaches the row', async () => {
    await act(async () => applyExtensionWaits(1, 'ses_a', [wait('w1', 'Deploy', { label: 'queued' })]));
    expect(host.textContent).toContain('Waiting on Deploy (queued) · Wait Kit');
    await act(async () => applyExtensionWaits(2, 'ses_a', [wait('w1', 'Deploy', { label: 'running' })]));
    expect(host.textContent).toContain('Waiting on Deploy (running) · Wait Kit');
  });

  test('several waits name one and open all of them below that row, each with its own stop', async () => {
    await act(async () => applyExtensionWaits(1, 'ses_a', [wait('w1', 'Deploy'), wait('w2', 'Review', { status: 'waking' }), wait('w3', 'Reply')]));
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-expanded]');
    expect(toggle?.textContent).toBe('Waiting on Review · Wait Kit · waking the agent · +2');
    expect(host.textContent).not.toContain('Deploy');
    expect(buttonLabels(host).at(-1)).toBe('Stop all');

    await act(async () => toggle?.click());
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    const list = document.getElementById(toggle?.getAttribute('aria-controls') ?? '');
    expect([...(list?.children ?? [])].map((row) => row.querySelector('span')?.textContent)).toEqual([
      'Waiting on Deploy · Wait Kit',
      'Waiting on Review · Wait Kit · waking the agent',
      'Waiting on Reply · Wait Kit',
    ]);
    expect(buttonLabels(list)).toEqual(['Stop waiting', 'Stop waiting', 'Stop waiting']);
    expect(list && toggle ? list.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_PRECEDING : 0).toBeTruthy();
  });

  test('each stop names its wait, and an ended row keeps its slot until the mouse leaves the list', async () => {
    const stops: string[] = [];
    const request = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      stops.push(new URL(String(input), 'http://localhost').search);
      return new Response(null, { status: 204 });
    });
    try {
      await act(async () => applyExtensionWaits(1, 'ses_a', [wait('w0', 'Deploy')]));
      const pressed = host.querySelector('button');
      // A wait that arrives while the single stop is pressed turns it into Stop all; that press ends nothing.
      await act(async () => applyExtensionWaits(2, 'ses_a', [wait('w0', 'Deploy'), wait('w9', 'Plan')]));
      await act(async () => pressed?.click());
      expect(stops).toEqual([]);
      await act(async () => applyExtensionWaits(3, 'ses_a', [wait('w0', 'Deploy')]));
      await act(async () => host.querySelector('button')?.click());
      expect(stops).toEqual(['?waitId=w0']);

      const four = [wait('w1', 'Deploy'), wait('w2', 'Review'), wait('w3', 'Reply'), wait('w4', 'Merge')];
      await act(async () => applyExtensionWaits(4, 'ses_a', four));
      const toggle = host.querySelector<HTMLButtonElement>('button[aria-expanded]');
      await act(async () => toggle?.click());
      const list = document.getElementById(toggle?.getAttribute('aria-controls') ?? '');
      const rows = () => [...(list?.children ?? [])].map((row) => row.querySelector('span')?.textContent?.split(' · ')[0] ?? null);
      const pointer = (type: string, pointerType: string, relatedTarget: Element | null) =>
        list?.children[1]?.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType, relatedTarget }));
      await act(async () => pointer('pointerover', 'mouse', null));
      await act(async () => list?.children[1]?.querySelector('button')?.click());
      expect(stops.at(-1)).toBe('?waitId=w2');
      expect(rows()).toEqual(['Waiting on Deploy', null, 'Waiting on Reply', 'Waiting on Merge']);

      await act(async () => applyExtensionWaits(5, 'ses_a', four.slice(2)));
      expect(rows()).toEqual([null, null, 'Waiting on Reply', 'Waiting on Merge']);

      // Waits that arrive meanwhile go on top, newest first, and keep their slots too.
      await act(async () => applyExtensionWaits(6, 'ses_a', [...four.slice(2), wait('w5', 'Plan')]));
      await act(async () => applyExtensionWaits(7, 'ses_a', [...four.slice(2), wait('w5', 'Plan'), wait('w6', 'Ship')]));
      expect(rows()).toEqual(['Waiting on Ship', 'Waiting on Plan', null, null, 'Waiting on Reply', 'Waiting on Merge']);
      await act(async () => applyExtensionWaits(8, 'ses_a', [...four.slice(2), wait('w6', 'Ship')]));
      expect(rows()).toEqual(['Waiting on Ship', null, null, null, 'Waiting on Reply', 'Waiting on Merge']);

      await act(async () => pointer('pointerout', 'touch', toggle));
      expect(rows()).toHaveLength(6);
      await act(async () => pointer('pointerout', 'mouse', toggle));
      expect(rows()).toEqual(['Waiting on Reply', 'Waiting on Merge', 'Waiting on Ship']);

      await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Stop all')?.click());
      expect(stops.at(-1)).toBe('');
    } finally {
      request.mockRestore();
    }
  });

  test('an open list never reopens by itself in another session or after the others ended', async () => {
    const three = (sessionID: string) => [wait('w1', 'Deploy', { sessionID }), wait('w2', 'Review', { sessionID }), wait('w3', 'Reply', { sessionID })];
    const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-expanded]');
    await act(async () => {
      applyExtensionWaits(1, 'ses_a', three('ses_a'));
      applyExtensionWaits(1, 'ses_b', three('ses_b'));
    });
    await act(async () => toggle()?.click());
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');

    await act(async () => root.render(<I18nProvider><ExtensionWaitStrip sessionId="ses_b" /></I18nProvider>));
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => toggle()?.click());
    await act(async () => applyExtensionWaits(2, 'ses_b', [wait('w1', 'Deploy', { sessionID: 'ses_b' })]));
    await act(async () => applyExtensionWaits(3, 'ses_b', three('ses_b')));
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
  });
});
