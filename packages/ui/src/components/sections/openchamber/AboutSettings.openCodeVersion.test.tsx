import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { act } from 'react';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

const environment = directoryEnvironment();
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  Element: window.Element, HTMLElement: window.HTMLElement, Node: window.Node, getComputedStyle: window.getComputedStyle.bind(window),
});

type Answer = () => Promise<Response>;
const never: Answer = () => new Promise<Response>(() => {});
const timedOut: Answer = async () => Response.json({ version: null, error: 'The operation was aborted due to timeout' }, { status: 500 });
const version = (value: string | null): Answer => async () => Response.json({ version: value });
const status = (currentVersion: string): Answer => async () => Response.json({
  available: false, currentVersion, latestVersion: currentVersion, upgrade: { supported: true },
});

let versionAnswer: Answer;
let statusAnswer: Answer;
let versionReads: number;
environment.respond((url) => {
  if (url.pathname === '/api/opencode/version') {
    versionReads += 1;
    return versionAnswer();
  }
  return url.pathname === '/api/opencode/upgrade-status' ? statusAnswer() : never();
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { AboutSettings } = await import('./AboutSettings');

let unmount: () => Promise<void>;
let host: HTMLElement;

beforeEach(() => {
  versionAnswer = never;
  statusAnswer = never;
  versionReads = 0;
});
afterEach(async () => { await unmount(); });

const settle = async () => { await act(async () => { await environment.settle(); }); };
const advance = async (ms: number) => {
  await act(async () => { jest.advanceTimersByTime(ms); });
  await settle();
};
const render = async () => {
  host = document.createElement('div');
  const root = createRoot(host);
  unmount = async () => { await act(async () => root.unmount()); };
  await act(async () => root.render(<I18nProvider><ThemeSystemProvider><AboutSettings /></ThemeSystemProvider></I18nProvider>));
  await settle();
};
const row = () => {
  const label = [...host.querySelectorAll('*')].find((element) => element.children.length === 0 && element.textContent === 'OpenCode version');
  let element = label?.parentElement;
  while (element && element.textContent === 'OpenCode version' && !element.querySelector('[data-spinner]')) element = element.parentElement;
  return { text: element?.textContent?.replace('OpenCode version', '').trim(), loading: Boolean(element?.querySelector('[data-spinner]')) };
};

test('shows a spinner instead of "unknown" while the version is being read', async () => {
  await render();
  expect(row()).toEqual({ text: '', loading: true });
});

test('shows the installed version without waiting for the update check', async () => {
  versionAnswer = version('2.6.7');
  await render();
  expect(row()).toEqual({ text: '2.6.7', loading: false });
});

test('recovers on its own when the first read times out', async () => {
  versionAnswer = timedOut;
  statusAnswer = timedOut;
  await render();
  expect(row()).toEqual({ text: '', loading: true });

  versionAnswer = version('2.6.7');
  await advance(1_000);
  expect(row()).toEqual({ text: '2.6.7', loading: false });
});

test('tries again when the answer has no version, and keeps a version it already shows', async () => {
  versionAnswer = version(null);
  await render();
  expect(row()).toEqual({ text: '', loading: true });

  versionAnswer = version('2.6.7');
  await advance(1_000);
  expect(row()).toEqual({ text: '2.6.7', loading: false });

  versionAnswer = version(null);
  await act(async () => { [...host.querySelectorAll('button')].find((button) => button.textContent === 'Check for updates')?.click(); });
  const reads = versionReads;
  await advance(1_000);
  expect(versionReads).toBeGreaterThan(reads);
  expect(row()).toEqual({ text: '2.6.7', loading: false });
});

test('says "unknown" once every retry failed, and stops asking', async () => {
  versionAnswer = timedOut;
  await render();
  for (const delay of [1_000, 3_000, 6_000, 16_000]) await advance(delay);
  expect(row()).toEqual({ text: 'unknown', loading: false });
  expect(versionReads).toBe(5);

  await advance(60_000);
  expect(versionReads).toBe(5);
});

test('takes the version from the update check when the version read keeps failing', async () => {
  versionAnswer = timedOut;
  statusAnswer = status('2.6.7');
  await render();
  expect(row()).toEqual({ text: '2.6.7', loading: false });
});

test('stops retrying when the page closes', async () => {
  versionAnswer = timedOut;
  await render();
  const reads = versionReads;
  await unmount();
  unmount = async () => {};
  await advance(60_000);
  expect(versionReads).toBe(reads);
});
