import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

mock.module('@/hooks/useEffectiveDirectory', () => ({
  useEffectiveDirectory: () => '/project',
  resolveEffectiveDirectory: () => '/project',
}));

import { ChatSurfaceProvider } from '@/components/chat/ChatSurfaceContext';
import { I18nProvider } from '@/lib/i18n';
import { useI18nStore } from '@/lib/i18n/store';
import * as runtimeAuth from '@/lib/runtime-auth';
import type { CodemodeNotice, PageAnswerNotice, PullRequestNotice, VideoNotice } from '@/lib/opencode/session-notices';
import { SessionNoticeBlock } from './SessionNoticeBlock';

const url = 'https://github.com/acme/app/pull/7';
const notice: PullRequestNotice = {
  kind: 'pull-request',
  url,
  number: 7,
  events: ['checks-failed', 'activity'],
  failedChecks: ['lint', 'unit'],
  authors: ['bob'],
  text: `<openchamber-pull-request url="${url}" number="7">\nPull request #7: a check failed.\n</openchamber-pull-request>`,
};

describe('SessionNoticeBlock: a pull request wake', () => {
  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'MouseEvent', 'IS_REACT_ACT_ENVIRONMENT'];
  let windowInstance: Window;
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;
  let host: HTMLDivElement;
  let root: Root;
  let open: ReturnType<typeof mock>;

  beforeEach(async () => {
    open = mock(() => null);
    windowInstance = new Window();
    Object.defineProperty(windowInstance, 'open', { value: open });
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      MouseEvent: windowInstance.MouseEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    // The mini chat has no panel or board, so its rows always leave for the browser.
    await act(async () => root.render(
      <I18nProvider>
        <ChatSurfaceProvider mode="mini-chat">
          <SessionNoticeBlock notice={notice} blockId="notice:msg_1" />
        </ChatSurfaceProvider>
      </I18nProvider>,
    ));
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  const click = async (init: MouseEventInit = {}): Promise<boolean> => {
    const link = host.querySelector('a');
    let notCancelled = false;
    await act(async () => {
      notCancelled = link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })) ?? false;
    });
    return notCancelled;
  };

  test('reads as one line of what changed, without the envelope or a way to expand it', () => {
    const text = host.textContent ?? '';
    expect(text).toContain('Pull request #7');
    expect(text).toContain('Checks failed: lint, unit');
    expect(text).toContain('New comment or review from bob');
    expect(text).not.toContain('openchamber-pull-request');
    expect(host.querySelector('[aria-expanded]')).toBeNull();
  });

  test('a click in the mini chat opens the pull request in the browser', async () => {
    expect(host.querySelector('a')?.getAttribute('href')).toBe(url);
    expect(await click()).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  test('a modified click keeps the browser\'s own meaning', async () => {
    expect(await click({ metaKey: true })).toBe(true);
  });
});

describe('SessionNoticeBlock: the answer to a page shown with answerLater', () => {
  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'IS_REACT_ACT_ENVIRONMENT'];
  let windowInstance: Window;
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;
  let host: HTMLDivElement;
  let root: Root;

  const render = async (notice: PageAnswerNotice) => {
    await act(async () => root.render(
      <I18nProvider>
        <SessionNoticeBlock notice={notice} blockId="notice:msg_1" />
      </I18nProvider>,
    ));
  };

  beforeEach(() => {
    windowInstance = new Window();
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  const envelope = '<openchamber-page-answer call="call_1" outcome="answered">\n...\n</openchamber-page-answer>';

  test('an answer reads as the page and the choice, folded, without the envelope', async () => {
    await render({ kind: 'page-answer', title: 'Schema', outcome: 'answered', summary: 'B', details: '```json\n"b"\n```', text: envelope });
    const text = host.textContent ?? '';
    expect(text).toContain('Answer to Schema: B');
    expect(text).not.toContain('openchamber-page-answer');
    expect(host.querySelector('[aria-expanded]')).not.toBeNull();
  });

  test('a declined page is one line with nothing to expand', async () => {
    await render({ kind: 'page-answer', title: 'Schema', outcome: 'declined', summary: '', details: '', text: envelope });
    expect(host.textContent).toContain('You declined Schema');
    expect(host.querySelector('[aria-expanded]')).toBeNull();
  });
});

describe('SessionNoticeBlock: background results', () => {
  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'CustomEvent', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame',
    'NodeList', 'SVGElement', 'getComputedStyle', 'IS_REACT_ACT_ENVIRONMENT'];
  let windowInstance: Window;
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;
  let host: HTMLDivElement;
  let root: Root;

  const render = async (notice: CodemodeNotice | VideoNotice) => {
    await act(async () => root.render(
      <I18nProvider>
        <SessionNoticeBlock notice={notice} blockId="notice:cm_1" />
      </I18nProvider>,
    ));
  };

  beforeEach(() => {
    windowInstance = new Window();
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      CustomEvent: windowInstance.CustomEvent,
      NodeList: windowInstance.NodeList,
      SVGElement: windowInstance.SVGElement,
      getComputedStyle: windowInstance.getComputedStyle.bind(windowInstance),
      ResizeObserver: windowInstance.ResizeObserver,
      requestAnimationFrame: windowInstance.requestAnimationFrame.bind(windowInstance),
      cancelAnimationFrame: windowInstance.cancelAnimationFrame.bind(windowInstance),
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  const rawEnvelope = '<background-result kind="codemode" id="cm_1" state="completed">\n{"exitCode":0,"output":"a\\nb"}\n</background-result>';

  test('completed video results start folded, while errors and cancellations never mount a player', async () => {
    const clip = { kind: 'video' as const, jobID: 'video_1', sessionID: 'ses_1', messageID: 'msg_1', text: 'result', path: '/project/clip.mp4' };
    await render({ ...clip, state: 'completed' });
    expect(host.textContent).toContain('Video ready');
    expect(host.textContent).toContain('clip.mp4');
    expect(host.querySelector('video')).toBeNull();
    const auth = spyOn(runtimeAuth, 'refreshRuntimeUrlAuthToken').mockResolvedValue('');
    try {
      await act(async () => host.querySelector<HTMLElement>('[aria-expanded="false"]')?.click());
      expect(host.querySelector('video')?.hasAttribute('controls')).toBe(true);
      expect(host.querySelector('video')?.getAttribute('src')).toContain('clip.mp4');
    } finally {
      auth.mockRestore();
    }
    for (const state of ['error', 'cancelled'] as const) {
      await render({ ...clip, state });
      expect(host.querySelector('video')).toBeNull();
    }
  });

  test('renders completed, non-zero exit, failed, stopped, and empty script notices with clear status', async () => {
    await render({ kind: 'codemode', jobID: 'cm_1', state: 'completed', exitCode: 0, output: '```text\nline 1\nline 2\n```', text: rawEnvelope });
    expect(host.textContent).toContain('Script finished');
    expect(host.textContent).toContain('line 1 line 2');
    expect(host.textContent).not.toContain('background-result');
    expect(host.querySelector('[aria-expanded]')).not.toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'completed', exitCode: 1, output: '```text\nFAIL\n```', text: rawEnvelope });
    expect(host.textContent).toContain('Script finished (exit 1)');
    expect(host.querySelector('use[href="#oc-error-warning"]')).not.toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'completed', signal: 'SIGTERM', output: '', shell: { output: 'partial' }, text: rawEnvelope });
    expect(host.textContent).toContain('Script finished (SIGTERM)');
    expect(host.querySelector('use[href="#oc-error-warning"]')).not.toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'completed', output: '', shell: { output: '', killed: 'daemon stopped' }, text: rawEnvelope });
    expect(host.textContent).toContain('Script finished (command interrupted)');
    expect(host.querySelector('use[href="#oc-error-warning"]')).not.toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'error', output: '```text\nTypeError: boom\n```', text: rawEnvelope });
    expect(host.textContent).toContain('Script failed');
    expect(host.querySelector('use[href="#oc-error-warning"]')).not.toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'cancelled', output: '```text\nInterrupted\n```', text: rawEnvelope });
    expect(host.textContent).toContain('Script stopped');
    expect(host.querySelector('use[href="#oc-close-circle"]')).not.toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'completed', output: '', text: rawEnvelope });
    expect(host.textContent).toContain('Script finished');
    expect(host.querySelector('[aria-expanded]')).toBeNull();

    await render({ kind: 'codemode', jobID: 'cm_1', state: 'completed', exitCode: 0, output: '', shell: { output: '' }, text: rawEnvelope });
    expect(host.querySelector('[aria-expanded]')).toBeNull();
  });

  test('labels the signal, killed reason and full output path in the selected language, keeping their values', async () => {
    const shellNotice: CodemodeNotice = {
      kind: 'codemode',
      jobID: 'cm_1',
      state: 'completed',
      signal: 'SIGKILL',
      output: '',
      shell: { output: 'partial', killed: 'timeout', fullOutputPath: '/tmp/out.log', tail: 'Logs: done' },
      text: rawEnvelope,
    };
    await render(shellNotice);
    expect(host.textContent).toContain('Signal: SIGKILL');
    expect(host.textContent).toContain('Killed: timeout');
    expect(host.textContent).toContain('Full output: /tmp/out.log');
    expect(host.textContent).toContain('Logs: done');

    const previousLocale = useI18nStore.getState().locale;
    try {
      await act(async () => {
        useI18nStore.getState().setLocale('uk');
        await import('@/lib/i18n/messages/uk');
      });
      expect(host.textContent).toContain('Сигнал: SIGKILL');
      expect(host.textContent).toContain('Перервано: timeout');
      expect(host.textContent).toContain('Повний вивід: /tmp/out.log');
      expect(host.textContent).not.toContain('Full output');
    } finally {
      await act(async () => useI18nStore.getState().setLocale(previousLocale));
    }
  });
});
