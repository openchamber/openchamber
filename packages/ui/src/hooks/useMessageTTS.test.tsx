import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { toast } from '@/components/ui';
import { useI18nStore } from '@/lib/i18n';
import { useConfigStore } from '@/stores/useConfigStore';
import { useMessageTTS, type UseMessageTTSReturn } from './useMessageTTS';
import { gestureGatedAudio, held } from './gestureAudio.fixture';

const audio = gestureGatedAudio();
const browserFetch = globalThis.fetch;
let speech: () => Promise<Response>;
let summary: () => Promise<Response>;
let root: Root;
let tts: UseMessageTTSReturn;
const Probe = () => {
    tts = useMessageTTS('reply');
    return null;
};

beforeEach(async () => {
    audio.played = 0;
    const dom = new Window({ url: 'http://localhost' });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.document });
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: audio.AudioContext });
    globalThis.fetch = async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/dictation/tts/speak') || url.endsWith('/api/voice/opencode/speech')) return speech();
        if (url.endsWith('/api/small-model/generate')) return summary();
        return Response.json({});
    };
    useConfigStore.setState({ voiceProvider: 'local', localTtsModelId: 'kokoro-v1_0', ttsInputMode: 'summarized' });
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

test('a manual Local reading plays when summary and speech finish after the tap', async () => {
    const summarized = held();
    const wav = held();
    summary = summarized.answer;
    speech = wav.answer;
    await act(async () => audio.tap(() => void tts.play('The upgrade is done. '.repeat(40), { fromUserGesture: true })));
    await act(async () => summarized.release(Response.json({ text: 'The upgrade is done.' })));
    await act(async () => wav.release(new Response(new Uint8Array([1]))));
    expect(audio.played).toBe(1);
});

test('a manual Local reading shows why synthesis failed', async () => {
    const failed = spyOn(toast, 'error');
    speech = async () => Response.json({ error: 'Kokoro model is unavailable' }, { status: 503 });
    await act(async () => tts.play('The upgrade is done.', { fromUserGesture: true }));
    expect(failed.mock.calls).toEqual([["Couldn't read the text aloud", { description: 'Kokoro model is unavailable' }]]);
    failed.mockRestore();
});

test('a manual reading with nothing to read says so, and an automatic one stays quiet', async () => {
    const told = spyOn(toast, 'info');
    const failed = spyOn(toast, 'error');
    let requests = 0;
    speech = async () => {
        requests += 1;
        return new Response(new Uint8Array([1]));
    };
    for (const [text, options] of [['```sh\nbun run build\n```', {}], ['https://example.com/guide', { summarize: false }], [' \n\t', {}]] as const) {
        await act(async () => tts.play(text, { ...options, fromUserGesture: true }));
        await act(async () => tts.play(text, options));
    }
    expect(told.mock.calls).toEqual(Array(3).fill(['Nothing to read aloud. Code blocks and links are skipped.']));
    expect(failed).not.toHaveBeenCalled();
    expect(requests).toBe(0);
    expect(tts.isPlaying).toBe(false);
    told.mockRestore();
    failed.mockRestore();
});

test('an unreadable OpenCode response is explained in the user\'s language, and other failures keep the server text', async () => {
    const failed = spyOn(toast, 'error');
    const { ttsChunkedMode, opencodeTtsModel } = useConfigStore.getState();
    await useI18nStore.getState().setLocale('uk');
    const read = async (body: { error: string; reasonCode?: string }, chunked: boolean) => {
        speech = async () => Response.json(body, { status: 502 });
        await act(async () => useConfigStore.setState({ voiceProvider: 'opencode', opencodeTtsModel: 'openrouter/tts', ttsChunkedMode: chunked, ttsInputMode: 'raw' }));
        await act(async () => audio.tap(() => void tts.play('The upgrade is done and every check passed. '.repeat(8), { fromUserGesture: true })));
        return failed.mock.calls.at(-1)?.[1]?.description;
    };
    try {
        const translated = 'OpenCode не зміг прочитати відповідь від openrouter/tts. Спробуйте ще раз або виберіть іншу модель у Налаштування → Голос.';
        const unreadable = { error: 'server text', reasonCode: 'provider_response_unreadable' };
        expect(await read(unreadable, false)).toBe(translated);
        expect(await read(unreadable, true)).toBe(translated);
        expect(await read({ error: 'openrouter/tts: quota' }, false)).toBe('openrouter/tts: quota');
    } finally {
        await act(async () => useConfigStore.setState({ ttsChunkedMode, opencodeTtsModel }));
        await useI18nStore.getState().setLocale('en');
        failed.mockRestore();
    }
});
