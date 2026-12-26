import { expect, test } from 'bun:test';
import { act, useMemo, useState } from 'react';
import type { DictationAudioSource } from '@/lib/dictation/use-dictation-audio-source';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

const environment = directoryEnvironment({ fakeTimers: false });
environment.respond(async () => Response.json({}));
const heard: Int16Array[] = [];
class SpeechWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage(data: Int16Array | string) { if (data instanceof Int16Array) heard.push(data); }
  terminate() {}
}
let voiceClosed = 0;
class Playback {
  async resume() {}
  async close() { voiceClosed += 1; }
}
Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { throw new Error('No microphone here'); } }, configurable: true });
Object.assign(window, { AudioContext: Playback });
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true, Worker: SpeechWorker, AudioContext: Playback, KeyboardEvent: window.KeyboardEvent,
  Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement, MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
});

const { createRoot } = await import('react-dom/client');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { testThemeContext } = await import('@/contexts/testing/appContexts');
const { I18nProvider } = await import('@/lib/i18n');
const { Conversation } = await import('@/lib/voice/conversation');
const { ComposerDictation } = await import('./ComposerDictation');
const { ConversationContext } = await import('./ConversationContext');

let micStops = 0;
const mic: DictationAudioSource = {
  start: async () => true, detachStream: () => undefined, stop: async () => { micStops += 1; }, subscribeLevel: () => () => {},
};
let conversation: InstanceType<typeof Conversation> | undefined;
const App = () => {
  const [view, setView] = useState<{ phase: 'listening' | null; muted: boolean; running: boolean }>({ phase: null, muted: false, running: false });
  const instance = useMemo(() => {
    const created = new Conversation({ sessionId: 'ses_1', directory: '/repo' }, mic, (phase, muted) => {
      setView({ phase: phase ? 'listening' : null, muted, running: phase !== null && phase !== 'paused' });
    });
    conversation = created;
    return created;
  }, []);
  return (
    <ConversationContext.Provider value={{ ...view, allowed: true, start: () => {}, duration: 0, instance, detached: false, preferred: () => false }}>
      <form><ComposerDictation isMobile={false} footerIconButtonClass="" footerPaddingClass="" iconSizeClass="" sendIconSizeClass="" onInsert={() => {}} onInsertAndSend={() => {}} /></form>
    </ConversationContext.Provider>
  );
};
const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
environment.cleanup(() => { act(() => root.unmount()); });

test('Mute silences the microphone and leaves the agent speaking', async () => {
  await act(async () => root.render(<ThemeSystemContext.Provider value={testThemeContext}><I18nProvider><App /></I18nProvider></ThemeSystemContext.Provider>));
  await act(async () => { conversation?.start(); });
  const press = async (label: RegExp) => {
    const button = [...host.querySelectorAll('button')].find((entry) => label.test(entry.getAttribute('aria-label') ?? ''));
    if (!button) throw new Error(`Missing button: ${label}`);
    await act(async () => { button.click(); });
  };
  const speak = () => conversation?.accept(Int16Array.of(900, -900));
  const status = () => host.querySelector('[role="status"]')?.textContent;

  await press(/^Mute/);
  expect({ micStops, voiceClosed }).toEqual({ micStops: 0, voiceClosed: 0 });
  expect(status()).toBe('Mic off');
  speak();
  expect([...(heard.at(-1) ?? [])]).toEqual([0, 0]);

  await press(/^Unmute/);
  speak();
  expect([...(heard.at(-1) ?? [])]).toEqual([900, -900]);

  await press(/^Mute/);
  await press(/^Pause/);
  expect({ micStops, voiceClosed }).toEqual({ micStops: 1, voiceClosed: 1 });
  await act(async () => { conversation?.resume(); });
  speak();
  expect([...(heard.at(-1) ?? [])]).toEqual([0, 0]);
});
