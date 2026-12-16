import { afterAll, afterEach, beforeEach, expect, jest, test } from 'bun:test';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { BROWSER_PANEL_AUTH_EVENT, BROWSER_PANEL_CERTIFICATE_EVENT } from '@/lib/browser/challenge-events';

const browser = new Window({ url: 'http://localhost/' });
let focused = true;
Object.defineProperty(browser.document, 'hasFocus', { value: () => focused });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent,
  navigator: browser.navigator, localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});

type Answer = { requestId: string; credentials: { username: string; password: string } | null };
type Request = { requestId: string; webContentsId: number; url: string; retry: boolean };

const answers: Answer[] = [];
const certificateAnswers: unknown[] = [];
Object.defineProperty(browser, '__OPENCHAMBER_DESKTOP__', {
  configurable: true,
  value: {
    invoke: async (command: string, args: Answer) => {
      if (command === 'desktop_browser_auth_respond') answers.push(args);
      if (command === 'desktop_browser_certificate_respond') certificateAnswers.push(args);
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
const renderPrompt = (visible: boolean) => act(async () => root?.render(<I18nProvider><BrowserAuthPrompt webview={webview} visible={visible} /></I18nProvider>));
const mount = async (visible = true) => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await renderPrompt(visible);
};

const ask = (detail: Request) => act(async () => {
  window.dispatchEvent(new CustomEvent(BROWSER_PANEL_AUTH_EVENT, { detail }));
});

const valueSetter = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
const typeInto = (input: HTMLInputElement, value: string) => act(async () => {
  if (!valueSetter) throw new Error('Input value setter missing');
  valueSetter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

const form = () => document.querySelector('form[role="dialog"]');
const submit = () => act(async () => { form()?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const setWindowFocus = (next: boolean) => act(async () => {
  focused = next;
  window.dispatchEvent(new Event(next ? 'focus' : 'blur'));
});

beforeEach(() => {
  focused = true;
  jest.useFakeTimers();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  answers.length = 0;
  certificateAnswers.length = 0;
  guestId = 7;
  document.body.innerHTML = '';
  jest.useRealTimers();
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

const certificate = {
  requestId: 'c1', webContentsId: 7, site: '192.0.2.1:4747', error: 'net::ERR_CERT_COMMON_NAME_INVALID',
  fingerprint: 'sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', subject: 'Demo device', issuer: 'Demo issuer',
  validStart: 1760000000, validExpiry: 1880000000,
};
const askCertificate = (detail = certificate) => act(async () => {
  window.dispatchEvent(new CustomEvent(BROWSER_PANEL_CERTIFICATE_EVENT, { detail }));
});
const dialog = () => document.querySelector('[role="dialog"]');

test('only the affected tab shows the certificate and Trust answers with just the request ID and choice', async () => {
  await mount();
  await askCertificate({ ...certificate, webContentsId: 9 });
  expect(dialog()).toBeNull();
  await askCertificate();
  expect(dialog()?.textContent).toContain('The certificate does not match this host.');
  for (const detail of [certificate.site, certificate.fingerprint, certificate.subject, certificate.issuer, 'Valid from', 'Valid until']) {
    expect(dialog()?.textContent).toContain(detail);
  }
  const [cancel, trust] = dialog()?.querySelectorAll('button') ?? [];
  expect(document.activeElement).toBe(cancel);
  expect(certificateAnswers).toEqual([]);
  await advance(500);
  await act(async () => trust.click());
  expect(certificateAnswers).toEqual([{ requestId: 'c1', trust: true }]);
  expect(dialog()).toBeNull();
});

test('certificates can be cancelled and a new main-frame navigation dismisses the old prompt', async () => {
  await mount();
  await askCertificate();
  await act(async () => document.querySelector('button')?.click());
  expect(certificateAnswers).toEqual([{ requestId: 'c1', trust: false }]);
  await askCertificate({ ...certificate, requestId: 'c2' });
  await act(async () => webview.dispatchEvent(Object.assign(new Event('did-start-navigation'), { isMainFrame: false })));
  expect(dialog()).not.toBeNull();
  await act(async () => webview.dispatchEvent(Object.assign(new Event('did-start-navigation'), { isMainFrame: true, isInPlace: true })));
  expect(dialog()).not.toBeNull();
  await act(async () => webview.dispatchEvent(Object.assign(new Event('did-start-navigation'), { isMainFrame: true })));
  expect(dialog()).toBeNull();
  expect(certificateAnswers).toEqual([{ requestId: 'c1', trust: false }]);
});

test('a main-frame navigation whose fields arrive in detail dismisses the old prompt too', async () => {
  await mount();
  await askCertificate();
  await act(async () => webview.dispatchEvent(new CustomEvent('did-start-navigation', { detail: { isMainFrame: false } })));
  expect(dialog()).not.toBeNull();
  await act(async () => webview.dispatchEvent(new CustomEvent('did-start-navigation', { detail: { isMainFrame: true, isSameDocument: true } })));
  expect(dialog()).not.toBeNull();
  await act(async () => webview.dispatchEvent(new CustomEvent('did-start-navigation', { detail: { isMainFrame: true } })));
  expect(dialog()).toBeNull();
});

test('stopping the load dismisses the certificate warning without dismissing sign-in', async () => {
  await mount();
  await askCertificate();
  await ask({ requestId: 'auth', webContentsId: 7, url: 'http://localhost:4747/', retry: false });
  await act(async () => webview.dispatchEvent(new Event('did-stop-loading')));
  expect(form()?.textContent).toContain('Sign in to localhost:4747');
  expect(certificateAnswers).toEqual([]);
});

test('Trust ignores early input for every request, while Cancel works at once', async () => {
  await mount();
  await askCertificate();
  const [cancel, trust] = dialog()?.querySelectorAll('button') ?? [];
  expect(cancel.disabled).toBe(false);
  expect(trust.disabled).toBe(true);
  await advance(499);
  await act(async () => trust.click());
  expect(certificateAnswers).toEqual([]);
  await advance(1);
  expect(trust.disabled).toBe(false);
  await act(async () => trust.click());
  expect(certificateAnswers).toEqual([{ requestId: 'c1', trust: true }]);

  await askCertificate({ ...certificate, requestId: 'c2' });
  const [newCancel, newTrust] = dialog()?.querySelectorAll('button') ?? [];
  expect(newTrust.disabled).toBe(true);
  await act(async () => newCancel.click());
  expect(certificateAnswers.at(-1)).toEqual({ requestId: 'c2', trust: false });
});

test('certificate prompts wait behind sign-in, and unmount refuses unanswered certificates', async () => {
  await mount();
  await ask({ requestId: 'auth', webContentsId: 7, url: 'http://localhost:4747/', retry: false });
  await askCertificate();
  expect(form()?.textContent).toContain('Sign in to localhost:4747');
  await submit();
  expect(dialog()?.textContent).toContain('Certificate warning');
  await act(async () => root?.unmount());
  root = null;
  expect(certificateAnswers).toEqual([{ requestId: 'c1', trust: false }]);
});

test('a newer certificate replaces the stale prompt for the same tab', async () => {
  await mount();
  await askCertificate();
  await askCertificate({ ...certificate, requestId: 'c2', subject: 'Replacement device' });
  expect(dialog()?.textContent).toContain('Replacement device');
  expect(dialog()?.textContent).not.toContain(certificate.subject);
  await advance(500);
  await act(async () => dialog()?.querySelectorAll('button')[1].click());
  expect(certificateAnswers).toEqual([{ requestId: 'c2', trust: true }]);
  expect(dialog()).toBeNull();
});

test('Trust waits 500 ms after a hidden tab becomes visible, including when it is shown again', async () => {
  const currentControl = document.createElement('button');
  document.body.append(currentControl);
  currentControl.focus();
  await mount(false);
  await askCertificate();
  expect(document.activeElement).toBe(currentControl);
  await advance(1000);
  await renderPrompt(true);
  const [cancel, trust] = dialog()?.querySelectorAll('button') ?? [];
  expect(document.activeElement).toBe(cancel);
  expect(cancel.disabled).toBe(false);
  expect(trust.disabled).toBe(true);
  await advance(499);
  await act(async () => trust.click());
  expect(certificateAnswers).toEqual([]);
  await advance(1);
  expect(trust.disabled).toBe(false);

  await renderPrompt(false);
  currentControl.focus();
  await advance(1000);
  await renderPrompt(true);
  expect(document.activeElement).toBe(cancel);
  expect(trust.disabled).toBe(true);
  await advance(500);
  expect(trust.disabled).toBe(false);
});

test('a visible certificate prompt waits 500 ms after the window gains focus', async () => {
  await setWindowFocus(false);
  await mount();
  await askCertificate();
  const [cancel, trust] = dialog()?.querySelectorAll('button') ?? [];
  await advance(1000);
  expect(cancel.disabled).toBe(false);
  expect(trust.disabled).toBe(true);
  await setWindowFocus(true);
  await advance(499);
  expect(trust.disabled).toBe(true);
  await advance(1);
  expect(trust.disabled).toBe(false);
});

test('blur disables Trust and refocusing starts a fresh delay while Cancel keeps working', async () => {
  await mount();
  await askCertificate();
  const [cancel, trust] = dialog()?.querySelectorAll('button') ?? [];
  await advance(500);
  expect(trust.disabled).toBe(false);
  await setWindowFocus(false);
  expect(trust.disabled).toBe(true);
  await setWindowFocus(true);
  await advance(499);
  expect(trust.disabled).toBe(true);
  await advance(1);
  expect(trust.disabled).toBe(false);
  await setWindowFocus(false);
  await act(async () => cancel.click());
  expect(certificateAnswers).toEqual([{ requestId: 'c1', trust: false }]);
});
