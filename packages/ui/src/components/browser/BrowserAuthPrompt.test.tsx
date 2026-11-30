import { afterAll, afterEach, expect, test } from 'bun:test';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent,
  navigator: browser.navigator, localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});

type Answer = { requestId: string; credentials: { username: string; password: string } | null };
type Request = { requestId: string; webContentsId: number; url: string; retry: boolean };

const answers: Answer[] = [];
Object.defineProperty(browser, '__OPENCHAMBER_DESKTOP__', {
  configurable: true,
  value: {
    invoke: async (command: string, args: Answer) => {
      if (command === 'desktop_browser_auth_respond') answers.push(args);
      return { answered: true };
    },
  },
});

// React's input-event support is detected when react-dom loads.
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { BrowserAuthPrompt } = await import('./BrowserAuthPrompt');

let guestId = 7;
const webview = Object.assign(document.createElement('div'), { getWebContentsId: () => guestId });

let root: Root | null = null;
const mount = async () => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(<I18nProvider><BrowserAuthPrompt webview={webview} /></I18nProvider>));
};

const ask = (detail: Request) => act(async () => {
  window.dispatchEvent(new CustomEvent('openchamber:browser-panel-auth-request', { detail }));
});

const valueSetter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
const typeInto = (input: HTMLInputElement, value: string) => act(async () => {
  if (!valueSetter) throw new Error('Input value setter missing');
  valueSetter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

const form = () => document.querySelector('form[role="dialog"]');
const submit = () => act(async () => { form()?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  answers.length = 0;
  guestId = 7;
  document.body.innerHTML = '';
});

afterAll(() => browser.happyDOM.abort());

test('asks for the tab that hit the challenge and sends what the user typed', async () => {
  await mount();
  await ask({ requestId: 'other', webContentsId: 8, url: 'http://localhost:4747/', retry: false });
  expect(form()).toBeNull();

  await ask({ requestId: 'r1', webContentsId: 7, url: 'http://localhost:4747/', retry: false });
  expect(form()?.textContent).toContain('Sign in to localhost:4747');
  expect(form()?.textContent).not.toContain('Wrong username or password');

  const [username, password] = document.querySelectorAll('input');
  await typeInto(username, 'lab');
  await typeInto(password, 'secret');
  await submit();

  expect(answers).toEqual([{ requestId: 'r1', credentials: { username: 'lab', password: 'secret' } }]);
  expect(form()).toBeNull();
});

test('Escape cancels, a retry says the last try failed, and a committed navigation drops what is still open', async () => {
  await mount();
  await ask({ requestId: 'r1', webContentsId: 7, url: 'http://localhost:4747/', retry: true });
  expect(form()?.textContent).toContain('Wrong username or password');

  const backdropPress = new Event('mousedown', { bubbles: true, cancelable: true });
  form()?.parentElement?.dispatchEvent(backdropPress);
  expect(backdropPress.defaultPrevented).toBe(true);

  await act(async () => { form()?.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Escape' })); });
  expect(answers).toEqual([{ requestId: 'r1', credentials: null }]);
  expect(form()).toBeNull();

  await ask({ requestId: 'r2', webContentsId: 7, url: 'http://localhost:4748/', retry: false });
  await act(async () => { webview.dispatchEvent(new Event('did-navigate')); });
  expect(answers.at(-1)).toEqual({ requestId: 'r2', credentials: null });
  expect(form()).toBeNull();
});

test('a tab moved to another place drops the old page question and asks once for the new page', async () => {
  await mount();
  await ask({ requestId: 'old', webContentsId: 7, url: 'http://localhost:4747/', retry: false });
  guestId = 9;
  await ask({ requestId: 'new', webContentsId: 9, url: 'http://localhost:4747/', retry: false });
  await submit();

  expect(answers).toEqual([{ requestId: 'new', credentials: { username: '', password: '' } }]);
  expect(form()).toBeNull();
});
