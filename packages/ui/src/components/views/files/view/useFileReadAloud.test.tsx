import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { gestureGatedAudio, held } from '@/hooks/gestureAudio.fixture';
import { useConfigStore } from '@/stores/useConfigStore';
import { useFileReadAloud } from './useFileReadAloud';

const audio = gestureGatedAudio();
const browserFetch = globalThis.fetch;
let root: Root;
let readAloud: ReturnType<typeof useFileReadAloud>;
const Probe = () => {
  readAloud = useFileReadAloud({ fileDocument: { fileContent: 'The upgrade is done.' } });
  return null;
};

beforeEach(async () => {
  const dom = new Window({ url: 'http://localhost' });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.document });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: audio.AudioContext });
  useConfigStore.setState({ voiceProvider: 'local', localTtsModelId: 'kokoro-v1_0' });
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  globalThis.fetch = browserFetch;
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'document');
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

test('file Read Aloud plays Local speech that arrives after the tap', async () => {
  const wav = held();
  globalThis.fetch = async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.endsWith('/api/dictation/tts/speak') ? wav.answer() : Response.json({});
  };
  await act(async () => audio.tap(() => readAloud.toggleTTS()));
  await act(async () => wav.release(new Response(new Uint8Array([1]))));
  expect(audio.played).toBe(1);
});
