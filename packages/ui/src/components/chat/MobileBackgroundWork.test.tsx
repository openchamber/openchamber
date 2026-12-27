import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { SyncEvent } from '@/lib/opencode/events';
import type { Session } from '@/lib/opencode/model';
import type { ExtensionWait } from '@/sync/extension-waits';

const waitStops: string[] = [];
let refusesStops = false;
const answer = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  const method = input instanceof Request ? input.method : init?.method;
  if (!url.pathname.startsWith('/api/extension-waits')) return new Promise<Response>(() => {});
  if (method !== 'DELETE') return new Response(null, { status: 503 });
  waitStops.push(`${url.pathname.split('/').at(-1)}${url.search}`);
  return new Response(null, { status: refusesStops ? 500 : 204 });
};

const dom = installDom(answer);
await import('@/sync/sync-context');
const { toast } = await import('@/components/ui');
const { I18nProvider } = await import('@/lib/i18n');
const { closeTopmostBackLayer } = await import('@/lib/mobileBackLayers');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { applyBackgroundImageEvents, resetBackgroundImages } = await import('@/sync/background-images');
const { applyBackgroundShellEvents, resetBackgroundShells } = await import('@/sync/background-shells');
const { applyExtensionWaits, resetExtensionWaitsForRuntimeSwitch } = await import('@/sync/extension-waits');
const { BackgroundWorkCounts, BackgroundWorkSheet } = await import('./MobileBackgroundWork');

const ROOT = 'ses_root';
const CHILD = 'ses_child';
const session = (id: string, parentID?: string): Session => ({
  id, parentID, projectID: 'project', directory: '/repo', title: id, cost: 0, time: { created: 1, updated: 1 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const wait = (waitId: string, title: string, extra: Partial<ExtensionWait> = {}): ExtensionWait => ({
  waitId, sessionID: ROOT, directory: '/repo', source: 'wait-kit/reply', extension: 'Wait Kit', title, label: null, startedAt: 1, status: 'waiting', ...extra,
});
const settled = (sessionID: string, callID: string, metadata: Record<string, string>): SyncEvent => ({
  type: 'message.tool.transition',
  properties: { sessionID, messageID: 'msg_1', partID: callID, transition: { kind: 'success', output: '', metadata, executed: true, end: Date.now() } },
});

let revision = 0;
const setWaits = (...waits: ExtensionWait[]) => act(async () => applyExtensionWaits(revision += 1, ROOT, waits));
const startCommand = (id: string, command: string, sessionID = ROOT) => act(async () => applyBackgroundShellEvents('/repo', [
  { type: 'shell.started', properties: { shell: { id, sessionID, command, file: `/tmp/${id}.out`, startedAt: Date.now() } } },
  settled(sessionID, `call_${id}`, { status: 'running', shellID: id }),
]));
const endCommand = (id: string) => act(async () => applyBackgroundShellEvents('/repo', [
  { type: 'shell.ended', properties: { shellID: id, end: { kind: 'removed' }, endedAt: Date.now() } },
]));
const startMedia = (id: string, path: string, sessionID = ROOT) => act(async () => applyBackgroundImageEvents('/repo', [
  settled(sessionID, `call_${id}`, { jobID: id, path, model: 'openai/gpt-image-2' }),
]));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  waitStops.length = 0;
  refusesStops = false;
  useGlobalSessionsStore.setState({ entityById: new Map([[ROOT, session(ROOT)], [CHILD, session(CHILD, ROOT)], ['ses_other', session('ses_other')]]) });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  resetBackgroundShells();
  resetBackgroundImages();
  resetExtensionWaitsForRuntimeSwitch();
  useGlobalSessionsStore.setState({ entityById: new Map() });
});
afterAll(() => dom.restore());

describe('the button beside the mic', () => {
  beforeEach(async () => {
    await act(async () => root.render(
      <I18nProvider><BackgroundWorkCounts sessionId={ROOT} onOpen={() => {}} besideDraft={false} /></I18nProvider>,
    ));
  });
  const shown = () => {
    const button = host.querySelector('button');
    return button && {
      name: button.getAttribute('aria-label'),
      counts: button.textContent,
      icons: [...button.querySelectorAll('use')].map((use) => use.getAttribute('href')),
    };
  };

  test('is absent while nothing of this chat runs', async () => {
    await startCommand('sh_other', 'bun run dev', 'ses_other');
    expect(host.innerHTML).toBe('');
  });

  test('counts waits alone, and says when one is waking the agent', async () => {
    await setWaits(wait('w1', 'Deploy'), wait('w2', 'Review'));
    expect(shown()).toEqual({ name: 'Waiting on a timer or an extension: 2', counts: '2', icons: ['#oc-timer'] });
    await setWaits(wait('w1', 'Deploy'), wait('w2', 'Review', { status: 'waking' }));
    expect(shown()?.name).toBe('Waiting on a timer or an extension: 2, waking the agent');
  });

  test('counts commands alone, the ones of a subagent too', async () => {
    await startCommand('sh_1', 'bun run dev');
    await startCommand('sh_2', 'vite preview', CHILD);
    expect(shown()).toEqual({ name: 'Background commands: 2', counts: '2', icons: ['#oc-terminal-box'] });
  });

  test('counts commands and media as one number beside the waits', async () => {
    await setWaits(wait('w1', 'Deploy'));
    await startMedia('image_1', '/repo/hero.png');
    expect(shown()).toEqual({ name: 'Waiting on a timer or an extension: 1, In the background: 1', counts: '11', icons: ['#oc-timer', '#oc-image'] });
    await startMedia('video_1', '/repo/intro.mp4');
    expect(shown()?.icons).toEqual(['#oc-timer', '#oc-file-video']);
    await startCommand('sh_1', 'bun run dev');
    expect(shown()).toEqual({ name: 'Waiting on a timer or an extension: 1, In the background: 3', counts: '13', icons: ['#oc-timer', '#oc-terminal-box'] });
  });
});

describe('the sheet', () => {
  const render = (openings: number) => act(async () => root.render(
    <I18nProvider><BackgroundWorkSheet sessionId={ROOT} directory="/repo" openings={openings} /></I18nProvider>,
  ));
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const groups = () => [...(sheet()?.querySelectorAll('[role="group"]') ?? [])];
  const group = (name: string) => groups().find((candidate) => candidate.getAttribute('aria-label') === name);
  const waits = () => group('Waiting on a timer or an extension');
  const commands = () => group('Background commands');
  const button = (scope: Element | undefined, name: string) => [...(scope?.querySelectorAll('button') ?? [])]
    .find((candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent) === name);
  const press = async (scope: Element | undefined, name: string) => {
    const target = button(scope, name);
    if (!target) throw new Error(`No button "${name}" in: ${scope?.textContent}`);
    await act(async () => target.click());
  };

  test('lists every wait, command and media job in its own group', async () => {
    await setWaits(
      wait('w1', 'Deploy', { label: 'queued' }),
      wait('w2', 'timer', { source: 'timer', args: { minutes: 10 }, startedAt: Date.now() - 150_000 }),
      wait('w3', 'timer', { source: 'timer', args: { minutes: 5 }, startedAt: Date.now() - 150_000, status: 'waking' }),
    );
    await startCommand('sh_1', 'bun run dev');
    await startMedia('image_1', '/repo/hero.png', CHILD);
    await render(0);
    expect(sheet()).toBeNull();

    await render(1);
    expect(groups().map((candidate) => candidate.getAttribute('aria-label'))).toEqual(['Waiting on a timer or an extension', 'Background commands', 'Media']);
    expect([...(waits()?.querySelectorAll('[dir="auto"]') ?? [])].map((row) => row.textContent)).toEqual([
      'Deploy (queued) · Wait Kit',
      'Timer · 10 min · 8 min left',
      'Timer · 5 min · waking the agent',
    ]);
    expect(commands()?.textContent).toContain('bun run dev');
    expect(commands()?.textContent).not.toContain('subagent');
    expect(group('Media')?.textContent).toContain('hero.png');
    expect(group('Media')?.textContent).toContain('subagent');
  });

  test('a wait is announced while the sheet is closed, until it ends', async () => {
    await render(0);
    const announced = () => host.querySelector('[role="status"]')?.textContent;
    expect(announced()).toBe('');
    await setWaits(wait('w1', 'Deploy', { status: 'waking' }));
    expect(announced()).toBe('Waiting on a timer or an extension: 1, waking the agent');
    await setWaits();
    expect(announced()).toBe('');
  });

  test('closes when the last item ends and stays closed for a job that starts later', async () => {
    await setWaits(wait('w1', 'Deploy'));
    await startCommand('sh_1', 'bun run dev');
    await render(1);
    await render(2);
    await setWaits();
    expect(sheet()).not.toBeNull();
    await endCommand('sh_1');
    expect(sheet()).toBeNull();
    await startCommand('sh_2', 'bun run watch');
    expect(sheet()).toBeNull();
    await render(3);
    expect(commands()?.textContent).toContain('bun run watch');
  });

  test('stays closed after the user closes it, whatever starts next', async () => {
    await render(0);
    await startCommand('sh_1', 'bun run dev');
    await render(1);
    await act(async () => { closeTopmostBackLayer(); });
    expect(sheet()).toBeNull();
    await startCommand('sh_2', 'bun run watch');
    expect(sheet()).toBeNull();
    await render(2);
    expect(sheet()).not.toBeNull();
  });

  test('an opening that finds nothing running is spent', async () => {
    await render(0);
    await render(1);
    await startCommand('sh_1', 'bun run dev');
    expect(sheet()).toBeNull();
  });

  test('Stop on a wait ends that wait, Stop all ends the rest, and one wait has no Stop all', async () => {
    await setWaits(wait('w1', 'Deploy'), wait('w2', 'Review'), wait('w3', 'Reply'));
    await startCommand('sh_1', 'bun run dev');
    await render(0);
    await render(1);
    await press(waits(), 'Stop Review');
    expect(waitStops).toEqual([`${ROOT}?waitId=w2`]);
    expect(waits()?.textContent).not.toContain('Review');
    await press(waits(), 'Stop all');
    expect(waitStops.slice(1)).toEqual([ROOT]);
    expect(waits()).toBeUndefined();

    await setWaits(wait('w4', 'Merge'));
    expect(button(waits(), 'Stop Merge')).toBeDefined();
    expect(button(waits(), 'Stop all')).toBeUndefined();
    expect(button(commands(), 'Stop all')).toBeUndefined();
  });

  test('a wait the server did not stop comes back with an error, without opening the closed sheet', async () => {
    refusesStops = true;
    let report = () => {};
    const reported = new Promise<void>((resolve) => { report = resolve; });
    const error = spyOn(toast, 'error').mockImplementation(() => { report(); return ''; });
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await setWaits(wait('w1', 'Deploy'));
      await render(0);
      await render(1);
      await act(async () => {
        button(waits(), 'Stop Deploy')?.click();
        await reported;
      });
      expect(error.mock.calls.map(([message]) => message)).toEqual(['Could not reach the server to stop waiting. Try again.']);
      expect(sheet()).toBeNull();
      await render(2);
      expect(waits()?.textContent).toContain('Deploy');
    } finally {
      error.mockRestore();
      warn.mockRestore();
    }
  });

  test('Stop on a command stops it in its own session, and Stop all stops the others once', async () => {
    const stop = spyOn(opencodeClient, 'stopBackgroundShells').mockResolvedValue(undefined);
    const stopped = () => stop.mock.calls.map(([call]) => [call.sessionID, call.sessionDirectory, ...call.shells.map((shell) => shell.shellID)]);
    try {
      await startCommand('sh_1', 'bun run dev');
      await startCommand('sh_2', 'bun run watch');
      await startCommand('sh_3', 'vite preview', CHILD);
      await startMedia('image_1', '/repo/hero.png');
      await render(0);
      await render(1);
      await press(commands(), 'Stop vite preview');
      expect(stopped()).toEqual([[CHILD, '/repo', 'sh_3']]);
      expect(button(commands(), 'Stop vite preview')?.disabled).toBe(true);
      await press(commands(), 'Stop all');
      expect(stopped().slice(1)).toEqual([[ROOT, '/repo', 'sh_1', 'sh_2']]);
      expect(button(commands(), 'Stop all')?.disabled).toBe(true);
    } finally {
      stop.mockRestore();
    }
  });

  test('Stop on a video cancels that job', async () => {
    const cancel = spyOn(opencodeClient, 'cancelBackgroundJob').mockResolvedValue(undefined);
    try {
      await startMedia('video_1', '/repo/intro.mp4');
      await render(0);
      await render(1);
      await press(group('Media'), 'Stop intro.mp4');
      expect(cancel.mock.calls).toEqual([['video_1', '/repo']]);
    } finally {
      cancel.mockRestore();
    }
  });
});
