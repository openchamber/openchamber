import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { MachineProvisionJob } from '@/lib/locations/machine-work-api';

const job = (overrides: Partial<MachineProvisionJob>): MachineProvisionJob => ({
  nodeId: '0123456789ab', state: 'running', awaitingConsent: false, signIn: null, account: null, storageNotSetUp: false, enrolment: null,
  invited: false, awaitingMatch: false, keysReady: false, syncing: null, synced: null, logins: [], syncOff: false, error: null, startedAt: 1,
  ...overrides,
});

test('waits for an answer on the machine and says why the setup ended when it was declined there', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  let answer = job({ awaitingConsent: true });
  const cancelled: string[] = [];
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, Element: browser.Element,
    Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), localStorage: browser.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string, init?: RequestInit) => {
      const url = new URL(input, browser.location.href);
      if (url.pathname !== '/api/openchamber/nodes/0123456789ab/account') return Response.json({}, { status: 404 });
      if (init?.method === 'DELETE') cancelled.push(url.pathname);
      return Response.json({ job: answer });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { MachineAccountDialog } = await import('./MachineAccountDialog');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const text = () => document.body.textContent ?? '';
  const button = (label: string) => [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  const render = async (key: string) => {
    await act(async () => root.render(<I18nProvider><MachineAccountDialog key={key} machine={{ id: '0123456789ab', name: 'Workshop' }} autoStart={false} onClose={() => undefined} /></I18nProvider>));
    await act(async () => undefined);
  };
  try {
    await render('waiting');
    expect(text()).toContain('Confirm on Workshop: open OpenChamber there and choose Allow.');
    await act(async () => button('Cancel')?.click());
    expect(cancelled).toEqual(['/api/openchamber/nodes/0123456789ab/account']);

    answer = job({ state: 'failed', error: { code: 'consent_declined', message: 'The setup was declined on that computer.' } });
    await render('declined');
    expect(text()).not.toContain('Confirm on Workshop');
    expect(text()).toContain('The setup was declined on that computer.');

    answer = job({ state: 'failed', error: { code: 'consent_timeout', message: 'timeout' } });
    await render('timeout');
    expect(text()).toContain('Nobody answered on that computer within 10 minutes. Start again and choose Allow there.');

    answer = job({
      state: 'cancelled',
      signIn: { userCode: 'ABCD-1234', verificationUri: 'https://account.test/device', verificationUriComplete: null, expiresAt: 1 },
      error: { code: 'cancelled', message: 'Cancelled' },
    });
    await render('cancelled');
    expect(text()).not.toContain('ABCD-1234');
    expect(button('Add') !== undefined).toBe(true);
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
