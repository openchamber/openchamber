import { afterAll, expect, jest, mock, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';

import type { ToolPart } from '@/lib/opencode/model';
import type { RequestedSecret, RequestedSecretRun } from '@/lib/opencode/tools';
import type { SecretCardRead, SecretConnection, SecretRunFields } from '@/lib/secretRequestAnswer';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  HTMLButtonElement: browser.HTMLButtonElement,
  Event: browser.Event,
  MutationObserver: browser.MutationObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

let directory = '/project';
let cardRead: SecretCardRead | null = null;
let reads = 0;
let readCard: (deadline?: number) => Promise<SecretCardRead | null> = async () => cardRead;
let answer: () => Promise<void> = async () => undefined;
let forget: () => Promise<SecretRunFields | null> = async () => null;
let connection: SecretConnection | null = { canSendValues: true, route: () => true, judged: true };
let readConnection: (deadline?: number) => Promise<SecretConnection | null> = async () => connection;
const answers: unknown[] = [];
const toasts: string[] = [];
mock.module('@/lib/i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: { machine?: string }) => (params?.machine ? `${key}:${params.machine}` : key) }),
  isRightToLeft: () => false,
}));
mock.module('@/sync/sync-context', () => ({ useSessionDirectory: () => directory }));
mock.module('@/lib/secretRequestAnswer', () => ({
  answerSecretRequest: async (input: unknown) => {
    answers.push(input);
    return answer();
  },
  readSecretCard: async (_input: { sessionId: string; callId: string }, _directory: string | undefined, deadline?: number) => {
    reads += 1;
    return readCard(deadline);
  },
  forgetSavedSecret: async () => forget(),
  readSecretConnection: async (deadline?: number) => readConnection(deadline),
  rememberedRefusal: () => null,
}));
const toastDetails: unknown[] = [];
mock.module('@/components/ui', () => ({ toast: { error: (title: string, options?: { description?: string }) => { toasts.push(title); toastDetails.push(options?.description); } } }));
mock.module('@/components/chat/lib/scroll/timelineScrollIntent', () => ({ dispatchPageWaiting: () => undefined }));
mock.module('@/stores/useUIStore', () => ({ useUIStore: () => false }));
mock.module('./ToolPart', () => ({ default: () => null }));

const { createRoot } = await import('react-dom/client');
const { SideRelayError } = await import('@/lib/relay/side-relay');
const { SecretForgetCard, SecretRequestCard, SecretRunCard } = await import('./SecretRequestCard');
const { resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } = await import('@/sync/global-blocking-requests');

afterAll(() => browser.close());

const part: ToolPart = {
  id: 'part-1',
  sessionID: 'ses-1',
  messageID: 'msg-1',
  type: 'tool',
  tool: 'openchamber_secret',
  callID: 'call-1',
  state: { status: 'pending', input: {}, raw: '' },
};
const request: RequestedSecret = { label: 'API key', reason: 'Needed for the test run', placeholder: undefined };

const renderCard = async (check: (container: HTMLDivElement) => void | Promise<void>, card: React.ReactElement = <SecretRequestCard part={part} request={request} />) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(card));
    await check(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
};

test('the eye reveals the typed value and hides it again, and hidden it is a one-time-code password field that keyboards do not learn from and Chrome does not offer to save', async () => {
  directory = '/project';
  await renderCard(async (container) => {
    const input = () => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
    const toggle = () => container.querySelector<HTMLButtonElement>('button[aria-pressed]')!;

    expect(input().type).toBe('password');
    expect(input().getAttribute('autocomplete')).toBe('one-time-code');
    expect(toggle().getAttribute('aria-label')).toBe('chat.secretRequest.showSecret');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement.prototype, 'value')!.set!.call(input(), 'sk-test-value');
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(input().value).toBe('sk-test-value');
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);

    await act(async () => toggle().click());
    expect(input().type).toBe('text');
    expect(input().getAttribute('autocomplete')).toBe('one-time-code');
    expect(input().value).toBe('sk-test-value');
    expect(toggle().getAttribute('aria-label')).toBe('chat.secretRequest.hideSecret');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');

    await act(async () => toggle().click());
    expect(input().type).toBe('password');
    expect(input().getAttribute('autocomplete')).toBe('one-time-code');
    expect(input().value).toBe('sk-test-value');
    expect(toggle().getAttribute('aria-label')).toBe('chat.secretRequest.showSecret');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
  });
});

test('a run card keeps each secret field alone in its form, so Safari finds no username to offer to save it with, and Enter or Run still sends it', async () => {
  directory = '/project';
  answers.length = 0;
  const run: RequestedSecretRun = { reason: 'Needed for the test run', command: 'deploy', program: 'deploy', fields: [{ env: 'API_KEY', label: 'API key', placeholder: undefined }] };
  cardRead = { kind: 'card', card: { fields: ['API_KEY'], reused: [], saved: [], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: false } };
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([[part.sessionID, { directory, permissions: [], forms: [], pages: [{ id: part.callID, sessionID: part.sessionID, title: 'deploy' }] }]]),
  });
  const sent = { sessionId: 'ses-1', callId: 'call-1', values: { API_KEY: 'fixture-not-a-secret' }, remember: [], save: [], saveGlobally: [], saved: [] };
  try {
    for (const press of ['enter', 'run'] as const) {
      await renderCard(async (container) => {
        const input = container.querySelector<HTMLInputElement>('input[aria-label="API key"]')!;
        expect(input.type).toBe('password');
        // The keep select's hidden input is in the card, with an id, which is what Safari pairs as a username.
        expect([...container.querySelectorAll('input')].some((other) => other !== input && other.id)).toBe(true);
        expect([...input.closest('form')!.querySelectorAll('input')]).toEqual([input]);

        await act(async () => {
          Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement.prototype, 'value')!.set!.call(input, 'fixture-not-a-secret');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => {
          if (press === 'enter') input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          else [...container.querySelectorAll('button')].find((button) => button.textContent === 'chat.secretRun.submit')!.click();
        });
        expect(answers).toEqual([sent]);
      }, <SecretRunCard part={part} run={run} />);
      answers.length = 0;
    }
  } finally {
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

const deployRun: RequestedSecretRun = { reason: 'Needed for the test run', command: 'deploy', program: 'deploy', fields: [{ env: 'API_KEY', label: 'API key', placeholder: undefined }] };
const freshKey: SecretCardRead = { kind: 'card', card: { fields: ['API_KEY'], reused: [], saved: [], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: false } };
const savedKey: SecretCardRead = { kind: 'card', card: { fields: ['API_KEY'], reused: [], saved: ['API_KEY'], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: false } };
const allowed: SecretConnection = { canSendValues: true, route: () => true, judged: true };
const refused: SecretConnection = { canSendValues: false, route: () => true, judged: true };
const takesValue = (input: HTMLInputElement) => !input.disabled && !input.readOnly;
const button = (container: HTMLDivElement, label: string) => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
const typeInto = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const submitForm = (container: HTMLDivElement) => act(async () => {
  container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
const endpointChanged = () => act(async () => {
  browser.dispatchEvent(new browser.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} }));
});
const waitOnCall = () => useGlobalBlockingRequestsStore.setState({
  bySession: new Map([[part.sessionID, { directory, permissions: [], forms: [], pages: [{ id: part.callID, sessionID: part.sessionID, title: 'deploy' }] }]]),
});

test('on a connection that may not carry a typed value, the fields stay in place but take nothing, the status line says what to do, the card keeps waiting and still declines', async () => {
  directory = '/project';
  answers.length = 0;
  connection = refused;
  waitOnCall();
  try {
    await renderCard(async (container) => {
      const field = container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
      expect(field.readOnly).toBe(true);
      expect(field.disabled).toBe(false);
      expect(container.textContent).toContain('chat.secretRequest.insecureShort');
      expect(container.querySelectorAll('[data-secret-request-status="waiting"]').length).toBe(1);
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    });

    answers.length = 0;
    cardRead = freshKey;
    await renderCard(async (container) => {
      const field = container.querySelector<HTMLInputElement>('input[aria-label="API key"]')!;
      expect(field.readOnly).toBe(true);
      expect(field.disabled).toBe(false);
      const keepTrigger = container.querySelector<HTMLButtonElement>('[aria-label="chat.secretRun.keepLabel"]')!;
      expect(keepTrigger.disabled || keepTrigger.hasAttribute('data-disabled')).toBe(true);
      expect(container.textContent).toContain('chat.secretRequest.insecureShort');
      expect(button(container, 'chat.secretRun.submit')!.disabled).toBe(true);
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    }, <SecretRunCard part={part} run={deployRun} />);

    answers.length = 0;
    cardRead = savedKey;
    await renderCard(async (container) => {
      expect(container.textContent).not.toContain('chat.secretRequest.insecureShort');
      await act(async () => button(container, 'chat.secretRun.submit')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', values: {}, remember: [], save: [], saveGlobally: [], saved: ['API_KEY'] }]);
    }, <SecretRunCard part={part} run={deployRun} />);
  } finally {
    connection = allowed;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('over plain HTTP a phone with a relay types and sends in both cards without a note, and when the relay fails the card, the typed value and Decline stay and the user is told', async () => {
  directory = '/project';
  answers.length = 0;
  toastDetails.length = 0;
  connection = { ...refused, relay: { kind: 'relay', send: async () => Response.json({}) } };
  answer = async () => { throw new SideRelayError('no relay', 'unsent'); };
  cardRead = freshKey;
  waitOnCall();
  try {
    for (const [card, label, save] of [
      [<SecretRequestCard part={part} request={request} />, 'chat.secretRequest.inputLabel', 'chat.secretRequest.save'],
      [<SecretRunCard part={part} run={deployRun} />, 'API key', 'chat.secretRun.submit'],
    ] as const) {
      answers.length = 0;
      await renderCard(async (container) => {
        const field = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        expect(field.readOnly).toBe(false);
        expect(container.querySelector('[data-secret-connection-status]')!.textContent).toBe('');
        await act(async () => {
          Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement.prototype, 'value')!.set!.call(field, 'fixture-not-a-secret');
          field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => button(container, save)!.click());
        expect(answers).toHaveLength(1);
        expect(toastDetails.at(-1)).toBe('secrets.relay.failed');
        expect(field.value).toBe('fixture-not-a-secret');
        expect(button(container, save)!.disabled).toBe(false);
        await act(async () => button(container, 'chat.secretRequest.decline')!.click());
        expect(answers.at(-1)).toMatchObject({ declined: true });
      }, card);
    }
  } finally {
    connection = allowed;
    answer = async () => undefined;
    cardRead = null;
    answers.length = 0;
    toasts.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a relay send that fails after the call settled or its card closed says nothing, and while the card waits an unknown outcome reads as unconfirmed and a refused device is told to pair again', async () => {
  directory = '/project';
  connection = { ...refused, relay: { kind: 'relay', send: async () => Response.json({}) } };
  cardRead = freshKey;
  const cards = [
    { card: <SecretRequestCard part={part} request={request} />, field: 'chat.secretRequest.inputLabel', save: 'chat.secretRequest.save', failed: 'chat.secretRequest.saveFailed' },
    { card: <SecretRunCard part={part} run={deployRun} />, field: 'API key', save: 'chat.secretRun.submit', failed: 'chat.secretRun.sendFailed' },
  ];
  const endings = [
    { ending: 'settled', reason: 'unconfirmed', shows: () => [] },
    { ending: 'closed', reason: 'unconfirmed', shows: () => [] },
    { ending: 'waiting', reason: 'unconfirmed', shows: () => [['secrets.relay.unconfirmed', 'secrets.relay.unconfirmedNote']] },
    { ending: 'waiting', reason: 'pair-again', shows: (failed: string) => [[failed, 'secrets.relay.pairAgain']] },
  ] as const;
  try {
    for (const { card, field, save, failed } of cards) for (const { ending, reason, shows } of endings) {
      waitOnCall();
      toasts.length = 0;
      toastDetails.length = 0;
      let failSend: () => void = () => undefined;
      answer = () => new Promise<void>((_resolve, reject) => {
        failSend = () => reject(new SideRelayError('the relay dropped', reason));
      });
      await renderCard(async (container) => {
        await typeInto(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!, 'fixture-not-a-secret');
        await act(async () => button(container, save)!.click());
        if (ending === 'settled') await act(async () => resetGlobalBlockingRequests());
        if (ending !== 'closed') await act(async () => failSend());
      }, card);
      if (ending === 'closed') await act(async () => failSend());
      expect(toasts.map((title, index) => [title, toastDetails[index]])).toEqual(shows(failed));
    }
  } finally {
    connection = allowed;
    answer = async () => undefined;
    cardRead = null;
    answers.length = 0;
    toasts.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a phone with no relay is told to answer from another window', async () => {
  directory = '/project';
  connection = { ...refused, relay: { kind: 'none' } };
  waitOnCall();
  try {
    await renderCard((container) => {
      expect(container.textContent).toContain('secrets.noRelay.short');
      expect(container.textContent).not.toContain('chat.secretRequest.insecureShort');
      expect(container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!.readOnly).toBe(true);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
    });
  } finally {
    connection = allowed;
    resetGlobalBlockingRequests();
  }
});

test('a card comes up at once with its fields disabled, and Decline and a Run of saved secrets answer while the connection read hangs or keeps failing', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  const cases = [
    { card: <SecretRequestCard part={part} request={request} />, read: null, field: 'chat.secretRequest.inputLabel', press: 'chat.secretRequest.decline', sent: { declined: true } },
    { card: <SecretRunCard part={part} run={deployRun} />, read: freshKey, field: 'API key', press: 'chat.secretRequest.decline', sent: { declined: true } },
    { card: <SecretRunCard part={part} run={deployRun} />, read: savedKey, field: null, press: 'chat.secretRun.submit', sent: { values: {}, remember: [], save: [], saveGlobally: [], saved: ['API_KEY'] } },
  ];
  jest.useFakeTimers();
  try {
    for (const stuck of [() => new Promise<SecretConnection | null>(() => undefined), async () => null]) {
      readConnection = stuck;
      for (const { card, read, field, press, sent } of cases) {
        cardRead = read;
        await renderCard(async (container) => {
          await advance(30_000);
          if (field) expect(takesValue(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!)).toBe(false);
          await act(async () => button(container, press)!.click());
          expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', ...sent }]);
        }, card);
        answers.length = 0;
      }
    }
  } finally {
    jest.useRealTimers();
    readConnection = async () => connection;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a new route takes the permission away at once, and a send that fails while the connection read stalls leaves Decline working and the card usable once the route answers', async () => {
  directory = '/project';
  answers.length = 0;
  readConnection = async () => allowed;
  const input = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
  try {
    await renderCard(async (container) => {
      await typeInto(input(container), 'fixture-not-a-secret');
      expect(button(container, 'chat.secretRequest.save')!.disabled).toBe(false);

      readConnection = () => new Promise(() => undefined);
      await endpointChanged();
      expect(takesValue(input(container))).toBe(false);
      expect(button(container, 'chat.secretRequest.save')!.disabled).toBe(true);

      readConnection = async () => allowed;
      await endpointChanged();
      expect(button(container, 'chat.secretRequest.save')!.disabled).toBe(false);

      answer = async () => {
        throw new Error('the server did not take it');
      };
      readConnection = () => new Promise(() => undefined);
      await submitForm(container);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);

      answer = async () => undefined;
      readConnection = async () => allowed;
      await endpointChanged();
      await submitForm(container);
      expect(answers.at(-1)).toEqual({ sessionId: 'ses-1', callId: 'call-1', value: 'fixture-not-a-secret' });
    });
  } finally {
    answer = async () => undefined;
    readConnection = async () => connection;
    answers.length = 0;
  }
});

test('a card keeps one status line under its actions in every connection state, so a refusal grows nothing; on a refusal the line says what to do, and its info hint holds the full note, opens on a tap and describes its button to screen readers', async () => {
  directory = '/project';
  waitOnCall();
  cardRead = freshKey;
  let judge: (next: SecretConnection | null) => void = () => undefined;
  const judging = () => new Promise<SecretConnection | null>((resolve) => {
    judge = resolve;
  });
  const statusLine = (container: HTMLDivElement) => {
    const line = container.querySelector<HTMLElement>('[data-secret-connection-status]');
    if (!line) throw new Error('the card has no status line');
    return line;
  };
  const card = (container: HTMLDivElement) => {
    const line = statusLine(container);
    return {
      line,
      lineClass: line.className,
      decline: !!button(container, 'chat.secretRequest.decline'),
      rest: [...container.querySelectorAll('*')].filter((element) => !line.contains(element)).map((element) => `${element.tagName}:${element.getAttribute('aria-label') ?? ''}`),
    };
  };
  const expectRefusal = async (container: HTMLDivElement) => {
    const line = statusLine(container);
    expect(line.textContent).toContain('chat.secretRequest.insecureShort');
    const hint = line.querySelector<HTMLButtonElement>('button[aria-label="settings.common.infoAria"]');
    if (!hint) throw new Error('the refusal has no info hint');
    expect(document.getElementById(hint.getAttribute('aria-describedby') ?? '')?.textContent).toBe('chat.secretRequest.insecureNote');
    expect(hint.getAttribute('aria-expanded')).toBe('false');
    await act(async () => hint.click());
    expect(hint.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain('chat.secretRequest.insecureNote');
    await act(async () => hint.click());
  };
  const cards = [
    { element: <SecretRequestCard part={part} request={request} />, field: 'chat.secretRequest.inputLabel', send: submitForm },
    { element: <SecretRunCard part={part} run={deployRun} />, field: 'API key', send: (container: HTMLDivElement) => act(async () => button(container, 'chat.secretRun.submit')!.click()) },
  ];
  try {
    for (const { element, field, send } of cards) {
      readConnection = judging;
      await renderCard(async (container) => {
        const unknown = card(container);
        expect(unknown.line.className.split(/\s+/).some((name) => /^h-/.test(name))).toBe(true);
        expect(unknown.decline).toBe(true);
        expect(unknown.line.textContent).toBe('');

        await act(async () => judge(refused));
        expect(card(container)).toEqual(unknown);
        await expectRefusal(container);

        await endpointChanged();
        expect(card(container)).toEqual(unknown);
        expect(statusLine(container).textContent).toBe('');
        await act(async () => judge(allowed));
        expect(card(container)).toEqual(unknown);
        expect(statusLine(container).textContent).toBe('');

        await typeInto(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!, 'fixture-not-a-secret');
        answer = async () => {
          throw new Error('the server did not take it');
        };
        await send(container);
        await act(async () => judge(refused));
        expect(card(container)).toEqual(unknown);
        await expectRefusal(container);
      }, element);
      answer = async () => undefined;
    }
  } finally {
    answer = async () => undefined;
    readConnection = async () => connection;
    cardRead = null;
    resetGlobalBlockingRequests();
  }
});

test('a value shown with the eye is hidden as soon as its field locks, the field turning into a password field while it is not read-only and keeping its draft, and stays hidden once the route answers', async () => {
  directory = '/project';
  const input = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
  const eye = (container: HTMLDivElement) => container.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
  try {
    for (const locking of [() => new Promise<SecretConnection | null>(() => undefined), async () => refused]) {
      readConnection = async () => allowed;
      await renderCard(async (container) => {
        await typeInto(input(container), 'fixture-not-a-secret');
        await act(async () => eye(container).click());
        expect(input(container).type).toBe('text');

        readConnection = locking;
        await endpointChanged();
        expect(input(container).type).toBe('password');
        expect(input(container).readOnly).toBe(false);
        expect(input(container).getAttribute('aria-disabled')).toBe('true');
        expect(input(container).value).toBe('fixture-not-a-secret');
        await typeInto(input(container), 'fixture-filled-in');
        expect(input(container).value).toBe('fixture-not-a-secret');

        readConnection = async () => allowed;
        await endpointChanged();
        expect(takesValue(input(container))).toBe(true);
        expect(input(container).type).toBe('password');
        expect(eye(container).getAttribute('aria-pressed')).toBe('false');
        expect(input(container).value).toBe('fixture-not-a-secret');
      });
    }
  } finally {
    readConnection = async () => connection;
  }
});

test('a locked field ignores a value that replaces its draft, so a later send carries what the user typed', async () => {
  directory = '/project';
  answers.length = 0;
  readConnection = async () => allowed;
  const input = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
  try {
    await renderCard(async (container) => {
      await typeInto(input(container), 'fixture-typed');
      readConnection = () => new Promise(() => undefined);
      await endpointChanged();
      await typeInto(input(container), 'fixture-filled-in');
      expect(input(container).value).toBe('fixture-typed');

      readConnection = async () => allowed;
      await endpointChanged();
      await submitForm(container);
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', value: 'fixture-typed' }]);
    });
  } finally {
    readConnection = async () => connection;
    answers.length = 0;
  }
});

test('a typed value the server refuses takes the permission away at once, so a second click sends nothing while the connection read stalls, and Decline answers at once', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  cardRead = freshKey;
  const cards = [
    { element: <SecretRequestCard part={part} request={request} />, field: 'chat.secretRequest.inputLabel', action: 'chat.secretRequest.save', send: submitForm },
    { element: <SecretRunCard part={part} run={deployRun} />, field: 'API key', action: 'chat.secretRun.submit', send: (container: HTMLDivElement) => act(async () => button(container, 'chat.secretRun.submit')!.click()) },
  ];
  try {
    for (const { element, field, action, send } of cards) {
      readConnection = async () => allowed;
      await renderCard(async (container) => {
        await typeInto(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!, 'fixture-not-a-secret');
        answer = async () => {
          throw new Error('This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent.');
        };
        readConnection = () => new Promise(() => undefined);
        await send(container);
        expect(answers.length).toBe(1);
        expect(takesValue(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!)).toBe(false);
        expect(button(container, action)!.disabled).toBe(true);
        expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);

        await send(container);
        expect(answers.length).toBe(1);

        answer = async () => undefined;
        await act(async () => button(container, 'chat.secretRequest.decline')!.click());
        expect(answers.at(-1)).toEqual({ sessionId: 'ses-1', callId: 'call-1', declined: true });
      }, element);
      answer = async () => undefined;
      answers.length = 0;
    }
  } finally {
    answer = async () => undefined;
    readConnection = async () => connection;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('failed answers while a connection read is under way wait for that read rather than start new ones, so its deadline holds', async () => {
  directory = '/project';
  answers.length = 0;
  let reads = 0;
  readConnection = () => {
    reads += 1;
    return new Promise(() => undefined);
  };
  try {
    await renderCard(async (container) => {
      expect(reads).toBe(1);
      answer = async () => {
        throw new Error('the server did not take it');
      };
      for (let click = 0; click < 3; click += 1) await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers.length).toBe(3);
      expect(reads).toBe(1);
    });
  } finally {
    answer = async () => undefined;
    readConnection = async () => connection;
    answers.length = 0;
  }
});

test('a server that answers its connection read in 9 seconds unlocks the card once later reads are given longer, and a new route starts again from the first deadline', async () => {
  directory = '/project';
  const pending: { deadline: number; resolve: (next: SecretConnection | null) => void }[] = [];
  readConnection = (deadline) => new Promise((resolve) => {
    pending.push({ deadline: deadline ?? 0, resolve });
  });
  const answerInNineSeconds = async () => {
    const read = pending.at(-1)!;
    await act(async () => read.resolve(read.deadline > 9_000 ? allowed : null));
  };
  const input = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
  jest.useFakeTimers();
  try {
    await renderCard(async (container) => {
      await answerInNineSeconds();
      await advance(2_000);
      await endpointChanged();
      for (let read = 0; read < 6 && !takesValue(input(container)); read += 1) {
        await answerInNineSeconds();
        await advance(2_000);
      }
      expect(takesValue(input(container))).toBe(true);
      expect(pending.map((read) => read.deadline)).toEqual([8_000, 16_000, 8_000, 16_000]);
    });
  } finally {
    jest.useRealTimers();
    readConnection = async () => connection;
  }
});

test('a connection read that gets no answer is read again, and the card takes a value once it is answered', async () => {
  directory = '/project';
  connection = null;
  jest.useFakeTimers();
  try {
    await renderCard(async (container) => {
      expect(container.querySelectorAll('input:not([disabled]):not([readonly])').length).toBe(0);
      connection = { canSendValues: true, route: () => true, judged: true };
      await advance(1_999);
      expect(container.querySelectorAll('input:not([disabled]):not([readonly])').length).toBe(0);
      await advance(1);
      expect(takesValue(container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!)).toBe(true);
    });
  } finally {
    jest.useRealTimers();
    connection = allowed;
  }
});

const savedForForget: SecretCardRead = { kind: 'card', card: { fields: [], reused: [], saved: ['API_KEY'], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: false } };
const hangs = () => new Promise<never>(() => undefined);

test('a Forget that fails while the card read after it hangs gives the buttons back at once, and Decline answers', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  cardRead = savedKey;
  forget = async () => {
    throw new Error('the server did not forget it');
  };
  try {
    await renderCard(async (container) => {
      readCard = hangs;
      await act(async () => button(container, 'chat.secretRun.forgetSaved')!.click());
      expect(button(container, 'chat.secretRun.forgetSaved')!.disabled).toBe(false);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    }, <SecretRunCard part={part} run={deployRun} />);
  } finally {
    readCard = async () => cardRead;
    forget = async () => null;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('Decline and a Run of saved secrets answer while a Forget is still under way, and Forget waits for its own to end', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  cardRead = savedKey;
  forget = hangs;
  try {
    await renderCard(async (container) => {
      await act(async () => button(container, 'chat.secretRun.forgetSaved')!.click());
      expect(button(container, 'chat.secretRun.forgetSaved')!.disabled).toBe(true);
      expect(button(container, 'chat.secretRun.submit')!.disabled).toBe(false);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    }, <SecretRunCard part={part} run={deployRun} />);
  } finally {
    forget = async () => null;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a Keep that fails while the card read after it hangs gives the buttons back at once, so Keep can be tried again', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  cardRead = savedForForget;
  answer = async () => {
    throw new Error('the server did not take it');
  };
  try {
    await renderCard(async (container) => {
      readCard = hangs;
      await act(async () => button(container, 'chat.secretForget.keep')!.click());
      expect(button(container, 'chat.secretForget.keep')!.disabled).toBe(false);
      expect(button(container, 'chat.secretForget.confirm')!.disabled).toBe(false);
      answer = async () => undefined;
      await act(async () => button(container, 'chat.secretForget.keep')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }, { sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    }, <SecretForgetCard part={part} />);
  } finally {
    answer = async () => undefined;
    readCard = async () => cardRead;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('while the first card read has not answered, a run card shows its fields locked with Decline, and fields still to type stay where they were once it answers', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  let finishRead: (read: SecretCardRead) => void = () => undefined;
  readCard = () => new Promise((resolve) => {
    finishRead = resolve;
  });
  try {
    await renderCard(async (container) => {
      const pending = container.querySelector<HTMLInputElement>('input[aria-label="API key"]')!;
      expect(takesValue(pending)).toBe(false);
      expect(button(container, 'chat.secretRun.submit')!.disabled).toBe(true);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);

      await act(async () => finishRead(freshKey));
      const answered = container.querySelector<HTMLInputElement>('input[aria-label="API key"]')!;
      expect(answered).toBe(pending);
      expect(takesValue(answered)).toBe(true);
    }, <SecretRunCard part={part} run={deployRun} />);

    readCard = hangs;
    await renderCard(async (container) => {
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    }, <SecretRunCard part={part} run={deployRun} />);
  } finally {
    readCard = async () => cardRead;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('while the first card read has not answered, a Forget card holds one row with Keep, and one saved name fills that row', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  let finishRead: (read: SecretCardRead) => void = () => undefined;
  readCard = () => new Promise((resolve) => {
    finishRead = resolve;
  });
  try {
    await renderCard(async (container) => {
      expect(container.querySelectorAll('li').length).toBe(1);
      expect(button(container, 'chat.secretForget.confirm')!.disabled).toBe(true);
      expect(button(container, 'chat.secretForget.keep')!.disabled).toBe(false);

      await act(async () => finishRead(savedForForget));
      expect(container.querySelectorAll('li').length).toBe(1);
      expect(container.querySelector('li')!.textContent).toContain('API_KEY');
      expect(button(container, 'chat.secretForget.confirm')!.disabled).toBe(false);
    }, <SecretForgetCard part={part} />);

    readCard = hangs;
    await renderCard(async (container) => {
      await act(async () => button(container, 'chat.secretForget.keep')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    }, <SecretForgetCard part={part} />);
  } finally {
    readCard = async () => cardRead;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('while the first card read of a machine card has not answered, the card shows its field locked with Decline', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  answers.length = 0;
  waitOnCall();
  readCard = hangs;
  try {
    await renderCard(async (container) => {
      expect(takesValue(container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!)).toBe(false);
      expect(button(container, 'chat.secretRequest.save')!.disabled).toBe(true);
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    });
  } finally {
    readCard = async () => cardRead;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a card read that gets no answer is read again with a longer deadline, back to the first one on a new route, and the fields arrive once it answers', async () => {
  directory = '/project';
  waitOnCall();
  const pending: { deadline: number; resolve: (read: SecretCardRead | null) => void }[] = [];
  readCard = (deadline) => new Promise((resolve) => {
    pending.push({ deadline: deadline ?? 0, resolve });
  });
  jest.useFakeTimers();
  try {
    await renderCard(async (container) => {
      await act(async () => pending.at(-1)!.resolve(null));
      await advance(2_000);
      await endpointChanged();
      await act(async () => pending.at(-1)!.resolve(null));
      await advance(2_000);
      await act(async () => pending.at(-1)!.resolve(freshKey));
      expect(takesValue(container.querySelector<HTMLInputElement>('input[aria-label="API key"]')!)).toBe(true);
      expect(pending.map((read) => read.deadline)).toEqual([8_000, 16_000, 8_000, 16_000]);
    }, <SecretRunCard part={part} run={deployRun} />);
  } finally {
    jest.useRealTimers();
    readCard = async () => cardRead;
    resetGlobalBlockingRequests();
  }
});

test('Decline answers while a typed Save or Run is still in flight, and a second Save or Run waits for the first to end', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  const hangs = () => new Promise<void>(() => undefined);
  try {
    answer = hangs;
    await renderCard(async (container) => {
      await typeInto(container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!, 'fixture-not-a-secret');
      await submitForm(container);
      expect(button(container, 'chat.secretRequest.save')!.disabled).toBe(true);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
      answer = async () => undefined;
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', value: 'fixture-not-a-secret' }, { sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    });

    answers.length = 0;
    cardRead = freshKey;
    answer = hangs;
    await renderCard(async (container) => {
      await typeInto(container.querySelector<HTMLInputElement>('input[aria-label="API key"]')!, 'fixture-not-a-secret');
      await act(async () => button(container, 'chat.secretRun.submit')!.click());
      expect(button(container, 'chat.secretRun.submit')!.disabled).toBe(true);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
      answer = async () => undefined;
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers.length).toBe(2);
      expect(answers.at(-1)).toEqual({ sessionId: 'ses-1', callId: 'call-1', declined: true });
    }, <SecretRunCard part={part} run={deployRun} />);
  } finally {
    answer = async () => undefined;
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a Save, Run or Forget that fails after Decline or Keep has answered the call raises no error', async () => {
  directory = '/project';
  waitOnCall();
  const cases = [
    { card: <SecretRequestCard part={part} request={request} />, read: null, field: 'chat.secretRequest.inputLabel', first: 'chat.secretRequest.save', then: 'chat.secretRequest.decline' },
    { card: <SecretRunCard part={part} run={deployRun} />, read: freshKey, field: 'API key', first: 'chat.secretRun.submit', then: 'chat.secretRequest.decline' },
    { card: <SecretForgetCard part={part} />, read: savedForForget, field: null, first: 'chat.secretForget.confirm', then: 'chat.secretForget.keep' },
  ];
  try {
    for (const { card, read, field, first, then } of cases) {
      cardRead = read;
      toasts.length = 0;
      let failFirst: () => void = () => undefined;
      answer = () => new Promise<void>((_resolve, reject) => {
        failFirst = () => reject(new Error('the answer timed out'));
      });
      await renderCard(async (container) => {
        if (field) await typeInto(container.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!, 'fixture-not-a-secret');
        await act(async () => button(container, first)!.click());
        answer = async () => undefined;
        await act(async () => button(container, then)!.click());
        await act(async () => failFirst());
        expect(toasts).toEqual([]);
      }, card);
    }
  } finally {
    answer = async () => undefined;
    cardRead = null;
    answers.length = 0;
    toasts.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a machine card this window lists as waiting keeps Decline or Keep while the machine reads it as not waiting yet', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  waitOnCall();
  cardRead = { kind: 'not-waiting' };
  const cases = [
    { card: <SecretRequestCard part={part} request={request} />, press: 'chat.secretRequest.decline' },
    { card: <SecretRunCard part={part} run={deployRun} />, press: 'chat.secretRequest.decline' },
    { card: <SecretForgetCard part={part} />, press: 'chat.secretForget.keep' },
  ];
  try {
    for (const { card, press } of cases) {
      answers.length = 0;
      await renderCard(async (container) => {
        expect(button(container, press)?.disabled).toBe(false);
        await act(async () => button(container, press)!.click());
        expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
      }, card);
    }
  } finally {
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a machine request card this window lists as waiting reads again while the machine reads it as not waiting, and takes a value once the machine confirms the wait', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  waitOnCall();
  cardRead = { kind: 'not-waiting' };
  const field = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
  jest.useFakeTimers();
  try {
    await renderCard(async (container) => {
      expect(takesValue(field(container))).toBe(false);
      cardRead = { kind: 'open' };
      await advance(2_000);
      expect(takesValue(field(container))).toBe(true);
    });
  } finally {
    jest.useRealTimers();
    cardRead = null;
    resetGlobalBlockingRequests();
  }
});

test('a machine card leaves the machine-only note of the route it left behind: on a new route whose read hangs it shows its fields locked with Decline or Keep', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  waitOnCall();
  const cases = [
    { card: <SecretRequestCard part={part} request={request} />, press: 'chat.secretRequest.decline' },
    { card: <SecretRunCard part={part} run={deployRun} />, press: 'chat.secretRequest.decline' },
    { card: <SecretForgetCard part={part} />, press: 'chat.secretForget.keep' },
  ];
  try {
    for (const { card, press } of cases) {
      readCard = async () => ({ kind: 'machine-only', needsUpdate: false });
      await renderCard(async (container) => {
        expect(container.textContent).toContain('chat.secretRequest.onMachine');
        expect(button(container, press)).toBeUndefined();

        readCard = () => new Promise(() => undefined);
        await endpointChanged();
        expect(container.textContent).not.toContain('chat.secretRequest.onMachine');
        expect(button(container, press)?.disabled).toBe(false);
        expect([...container.querySelectorAll<HTMLInputElement>('input[type="password"]')].some(takesValue)).toBe(false);
      }, card);
    }
  } finally {
    readCard = async () => cardRead;
    resetGlobalBlockingRequests();
  }
});

test('a machine request card whose wait only its read confirmed keeps Decline across a route change while the new read hangs, its field taking nothing until the new route answers', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  resetGlobalBlockingRequests();
  answers.length = 0;
  readCard = async () => ({ kind: 'open' });
  const field = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]');
  try {
    await renderCard(async (container) => {
      expect(takesValue(field(container)!)).toBe(true);

      readCard = () => new Promise(() => undefined);
      readConnection = () => new Promise(() => undefined);
      await endpointChanged();
      expect(container.querySelector('[data-waiting-page]')).not.toBeNull();
      expect(takesValue(field(container)!)).toBe(false);
      expect(button(container, 'chat.secretRequest.save')!.disabled).toBe(true);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
      await act(async () => button(container, 'chat.secretRequest.decline')!.click());
      expect(answers).toEqual([{ sessionId: 'ses-1', callId: 'call-1', declined: true }]);
    });
  } finally {
    readCard = async () => cardRead;
    readConnection = async () => connection;
    answers.length = 0;
  }
});

test('a run card asks for fields named constructor and toString like any other and sends what was typed in them', async () => {
  directory = '/project';
  answers.length = 0;
  waitOnCall();
  const run: RequestedSecretRun = { reason: 'Needed for the test run', command: 'deploy', program: 'deploy', fields: [{ env: 'constructor', label: 'First', placeholder: undefined }, { env: 'toString', label: 'Second', placeholder: undefined }] };
  cardRead = { kind: 'card', card: { fields: ['constructor', 'toString'], reused: [], saved: [], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: false } };
  try {
    await renderCard(async (container) => {
      const input = (label: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      expect(input('First').value).toBe('');
      expect(button(container, 'chat.secretRun.submit')!.disabled).toBe(true);
      expect(container.textContent).toContain('chat.secretRun.keepOnce');

      await typeInto(input('First'), 'fixture-first');
      expect(button(container, 'chat.secretRun.submit')!.disabled).toBe(true);
      await typeInto(input('Second'), 'fixture-second');
      await act(async () => button(container, 'chat.secretRun.submit')!.click());
      expect(answers.at(-1)).toEqual({ sessionId: 'ses-1', callId: 'call-1', values: { constructor: 'fixture-first', toString: 'fixture-second' }, remember: [], save: [], saveGlobally: [], saved: [] });
    }, <SecretRunCard part={part} run={run} />);
  } finally {
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});

test('a machine card the hub accepts here names the machine the value goes to', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'open' };
  await renderCard((container) => {
    expect(container.querySelector('input[aria-label="chat.secretRequest.inputLabel"]')).not.toBeNull();
    expect(container.textContent).toContain('chat.secretRequest.privacyOnMachine:sessions.sidebar.grouping.machineUnnamed');
    expect(container.textContent).not.toContain('chat.secretRequest.onMachine');
  });
});

test('a machine card answered in another window drops its input at once, though the call still reads as running', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'open' };
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([[part.sessionID, { directory, permissions: [], forms: [], pages: [{ id: part.callID, sessionID: part.sessionID, title: 'API key' }] }]]),
  });
  try {
    await renderCard(async (container) => {
      expect(container.querySelectorAll('input').length).toBe(1);

      readCard = () => new Promise(() => undefined);
      await act(async () => resetGlobalBlockingRequests());
      expect(container.querySelectorAll('input').length).toBe(0);
      expect(container.querySelector('[data-waiting-page]')).toBeNull();
    });
  } finally {
    readCard = async () => cardRead;
    resetGlobalBlockingRequests();
  }
});

test('a machine card whose wait this window hears nothing about asks only while the machine confirms the wait', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'not-waiting' };
  jest.useFakeTimers();
  try {
    await renderCard(async (container) => {
      expect(container.querySelectorAll('input').length).toBe(0);

      cardRead = { kind: 'open' };
      await advance(2_000);
      expect(container.querySelectorAll('input').length).toBe(1);

      cardRead = { kind: 'not-waiting' };
      await advance(4_000);
      expect(container.querySelectorAll('input').length).toBe(0);
    });
  } finally {
    jest.useRealTimers();
  }
});

test('a machine card that cannot be answered here keeps the machine-only note, with the update it needs', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'machine-only', needsUpdate: true };
  await renderCard((container) => {
    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).toContain('chat.secretRequest.onMachine');
    expect(container.textContent).toContain('chat.secretRequest.machineNeedsUpdate:sessions.sidebar.grouping.machineUnnamed');
  });
  cardRead = { kind: 'machine-only', needsUpdate: false };
  await renderCard((container) => {
    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).toContain('chat.secretRequest.onMachine');
    expect(container.textContent).not.toContain('machineNeedsUpdate');
  });
});

test('a machine card checks again when the window moves to another route to the hub', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'open' };
  await renderCard(async (container) => {
    expect(container.querySelectorAll('input').length).toBe(1);
    cardRead = { kind: 'machine-only', needsUpdate: false };
    await act(async () => {
      browser.dispatchEvent(new browser.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} }));
    });
    expect(container.querySelectorAll('input').length).toBe(0);
    expect(container.textContent).toContain('chat.secretRequest.onMachine');
  });
});

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

test('a machine card whose read keeps failing keeps its field locked with Decline, never the machine-only note, and reads again less and less often for as long as it waits', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = null;
  reads = 0;
  waitOnCall();
  jest.useFakeTimers();
  const field = (container: HTMLDivElement) => container.querySelector<HTMLInputElement>('input[aria-label="chat.secretRequest.inputLabel"]')!;
  try {
    await renderCard(async (container) => {
      expect(container.textContent).not.toContain('chat.secretRequest.onMachine');
      expect(takesValue(field(container))).toBe(false);
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);
      expect(reads).toBe(1);
      await advance(2_000);
      expect(reads).toBe(2);
      await advance(3_999);
      expect(reads).toBe(2);
      await advance(1);
      expect(reads).toBe(3);
      for (let minute = 0; minute < 20; minute += 1) await advance(30_000);
      expect(reads).toBeGreaterThan(15);
      expect(container.textContent).not.toContain('chat.secretRequest.onMachine');
      expect(button(container, 'chat.secretRequest.decline')!.disabled).toBe(false);

      cardRead = { kind: 'open' };
      await advance(30_000);
      expect(takesValue(field(container))).toBe(true);
    });
  } finally {
    jest.useRealTimers();
    cardRead = null;
    resetGlobalBlockingRequests();
  }
});

test('a machine card the hub refuses for good is not read again', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'machine-only', needsUpdate: false };
  reads = 0;
  jest.useFakeTimers();
  try {
    await renderCard(async (container) => {
      await advance(120_000);
      expect(reads).toBe(1);
      expect(container.textContent).toContain('chat.secretRequest.onMachine');
    });
  } finally {
    jest.useRealTimers();
  }
});

test('a read started after a failed send never brings the inputs back over a newer machine-only answer', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  cardRead = { kind: 'open' };
  let finishSlowRead: (read: SecretCardRead) => void = () => undefined;
  try {
    await renderCard(async (container) => {
      const input = container.querySelector<HTMLInputElement>('input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement.prototype, 'value')!.set!.call(input, 'fixture-not-a-secret');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      answer = async () => {
        throw new Error('the hub did not take it');
      };
      readCard = () => new Promise((resolve) => {
        finishSlowRead = resolve;
      });
      await act(async () => {
        container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      readCard = async () => cardRead;
      cardRead = { kind: 'machine-only', needsUpdate: false };
      await act(async () => {
        browser.dispatchEvent(new browser.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} }));
      });
      expect(container.textContent).toContain('chat.secretRequest.onMachine');

      await act(async () => finishSlowRead({ kind: 'open' }));
      expect(container.querySelectorAll('input').length).toBe(0);
      expect(container.textContent).toContain('chat.secretRequest.onMachine');
    });
  } finally {
    answer = async () => undefined;
    readCard = async () => cardRead;
  }
});

test('a Forget that lands after a newer machine-only read never brings the inputs back', async () => {
  directory = '/nodes/a1b2c3d4e5f6/home/me/app';
  const saved: SecretRunFields = { fields: ['API_KEY'], reused: [], saved: ['API_KEY'], savedGlobally: [], savedInBoth: [], canSave: true, canSaveGlobally: false };
  const run: RequestedSecretRun = { reason: 'Needed for the test run', command: 'deploy', program: 'deploy', fields: [{ env: 'API_KEY', label: 'API key', placeholder: undefined }] };
  cardRead = { kind: 'card', card: saved };
  let finishForget: (card: SecretRunFields) => void = () => undefined;
  forget = () => new Promise((resolve) => {
    finishForget = resolve;
  });
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([[part.sessionID, { directory, permissions: [], forms: [], pages: [{ id: part.callID, sessionID: part.sessionID, title: 'deploy' }] }]]),
  });
  try {
    await renderCard(async (container) => {
      const forgetButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'chat.secretRun.forgetSaved')!;
      await act(async () => forgetButton.click());

      cardRead = { kind: 'machine-only', needsUpdate: false };
      await act(async () => {
        browser.dispatchEvent(new browser.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} }));
      });
      expect(container.textContent).toContain('chat.secretRequest.onMachine');

      await act(async () => finishForget({ ...saved, saved: [] }));
      expect(container.querySelectorAll('input').length).toBe(0);
      expect(container.textContent).toContain('chat.secretRequest.onMachine');
    }, <SecretRunCard part={part} run={run} />);
  } finally {
    forget = async () => null;
    resetGlobalBlockingRequests();
  }
});

test('in a run card with several fields, the keyboard key says Next while another field is empty, and Enter moves there until all are filled', async () => {
  answers.length = 0;
  const part: ToolPart = {
    id: 'part-3',
    sessionID: 'ses-3',
    messageID: 'msg-3',
    type: 'tool',
    tool: 'openchamber_secret_run',
    callID: 'call-3',
    state: { status: 'pending', input: {}, raw: '' },
  };
  const run: RequestedSecretRun = {
    reason: 'Needed for the test run',
    command: 'deploy',
    program: 'deploy',
    fields: [{ env: 'API_KEY', label: 'API key', placeholder: undefined }, { env: 'API_SECRET', label: 'API secret', placeholder: undefined }],
  };
  directory = '/project';
  cardRead = { kind: 'card', card: { fields: ['API_KEY', 'API_SECRET'], reused: [], saved: [], savedGlobally: [], savedInBoth: [], canSave: false, canSaveGlobally: false } };
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([[part.sessionID, { directory, permissions: [], forms: [], pages: [{ id: part.callID, sessionID: part.sessionID, title: 'deploy' }] }]]),
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const field = (label: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const type = (label: string, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement.prototype, 'value')!.set!.call(field(label), value);
    field(label).dispatchEvent(new Event('input', { bubbles: true }));
  });
  const enter = (label: string) => act(async () => {
    field(label).closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

  try {
    await act(async () => root.render(<SecretRunCard part={part} run={run} />));
    expect(field('API key').getAttribute('enterkeyhint')).toBe('next');
    expect(field('API secret').getAttribute('enterkeyhint')).toBe('next');

    await type('API key', 'fixture-key');
    await enter('API key');
    expect(document.activeElement).toBe(field('API secret'));
    expect(answers).toEqual([]);
    expect(field('API key').getAttribute('enterkeyhint')).toBe('next');
    expect(field('API secret').getAttribute('enterkeyhint')).toBeNull();

    await type('API secret', 'fixture-secret');
    await enter('API secret');
    expect(answers).toEqual([{ sessionId: 'ses-3', callId: 'call-3', values: { API_KEY: 'fixture-key', API_SECRET: 'fixture-secret' }, remember: [], save: [], saveGlobally: [], saved: [] }]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    cardRead = null;
    answers.length = 0;
    resetGlobalBlockingRequests();
  }
});
