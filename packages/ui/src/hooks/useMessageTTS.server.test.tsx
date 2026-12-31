import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

import { toast } from '@/components/ui';
import { useConfigStore } from '@/stores/useConfigStore';
import { useMessageTTS, type UseMessageTTSReturn } from './useMessageTTS';

let beforeSchedule = () => {};

class FakeAudioContext {
    state = 'running';
    destination = {};
    currentTime = 0;
    createBuffer() { return {}; }
    createBufferSource() {
        return { buffer: null, playbackRate: {}, detune: {}, connect() {}, start() {}, stop() {} };
    }
    createGain() {
        beforeSchedule();
        return { gain: {}, connect() {} };
    }
    async decodeAudioData() { return { duration: 1 }; }
}

const REFUSAL = 'Failed to generate speech: the model has been shut down';
const refused = () => Response.json({ error: REFUSAL }, { status: 500 });
const longText = [
    'The first sentence is long enough to become a separate synthesis chunk of its own.',
    'The second sentence is also long enough to become a separate synthesis chunk of its own.',
    'The third sentence is just as long, so that the whole reply is read in several chunks.',
].join(' ');

const globalNames = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT', 'fetch'];

for (const voiceProvider of ['openai', 'openai-compatible', 'opencode'] as const) describe(`a reading with the ${voiceProvider} choice`, () => {
    let root: Root;
    let tts: UseMessageTTSReturn;
    let other: UseMessageTTSReturn;
    let speech: (signal: AbortSignal) => Promise<Response>;
    let signals: AbortSignal[];
    let requested: Promise<void>;
    let markRequested = () => {};
    let descriptors: Array<[string, PropertyDescriptor | undefined]>;
    let initialConfig: ReturnType<typeof useConfigStore.getState>;
    let toastError: ReturnType<typeof spyOn<typeof toast, 'error'>>;

    const Probe = () => {
        tts = useMessageTTS('message');
        other = useMessageTTS('other message');
        return null;
    };

    beforeEach(async () => {
        signals = [];
        requested = new Promise((resolve) => { markRequested = resolve; });
        speech = async () => refused();
        beforeSchedule = () => {};
        initialConfig = useConfigStore.getState();
        descriptors = globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
        const dom = new Window({ url: 'http://localhost' });
        Object.assign(dom, { AudioContext: FakeAudioContext });
        Object.assign(globalThis, {
            window: dom,
            document: dom.document,
            IS_REACT_ACT_ENVIRONMENT: true,
            fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = input instanceof Request ? input.url : String(input);
                if (!url.includes('/api/tts/speak') && !url.includes('/api/voice/opencode/speech')) {
                    return Response.json({ openai: true, openaiCompatible: false, stt: false });
                }
                const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
                if (!signal) throw new Error('Missing abort signal');
                signals.push(signal);
                markRequested();
                return speech(signal);
            },
        });
        toastError = spyOn(toast, 'error').mockImplementation(() => '');
        useConfigStore.setState({
            voiceProvider,
            openaiCompatibleUrl: 'http://localhost:8880/v1',
            voiceApiKeys: { openai: true, openaiCompatible: false, stt: false },
            showMessageTTSButtons: true,
            ttsInputMode: 'raw',
            ttsChunkedMode: false,
        });
        const { createRoot } = await import('react-dom/client');
        root = createRoot(document.createElement('div'));
        await act(async () => root.render(<Probe />));
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        toastError.mockRestore();
        useConfigStore.setState(initialConfig);
        for (const [name, descriptor] of descriptors) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    });

    const descriptions = () => toastError.mock.calls.map((call) => call[1]?.description);

    test('ends a reply with nothing to say after cleanup without a request or a failure message', async () => {
        const toastInfo = spyOn(toast, 'info').mockImplementation(() => '');
        await act(async () => { useConfigStore.setState({ ttsInputMode: 'sanitized' }); });
        const nothingToSay = '```ts\nconst answer = 42;\n```\n\nhttps://example.com/docs\n\n/usr/local/bin';
        await act(async () => tts.play(nothingToSay));
        await act(async () => tts.play(nothingToSay, { fromUserGesture: true }));
        expect(signals).toHaveLength(0);
        expect(descriptions()).toEqual([]);
        expect(toastInfo).toHaveBeenCalledTimes(1);
        expect(tts.isPlaying).toBe(false);
        toastInfo.mockRestore();
    });

    test('shows a refusal of a manual reading once', async () => {
        await act(async () => tts.play('Hello.', { fromUserGesture: true }));
        expect(signals).toHaveLength(1);
        expect(descriptions()).toEqual([REFUSAL]);
        expect(tts.isPlaying).toBe(false);
    });

    test('shows one message when every chunk of a long reply is refused', async () => {
        await act(async () => { useConfigStore.setState({ ttsChunkedMode: true }); });
        await act(async () => tts.play(longText));
        expect(signals.length).toBeGreaterThan(1);
        expect(descriptions()).toEqual([REFUSAL]);
    });

    for (const eligible of [true, false]) test(`${eligible ? 'shows' : 'hides'} a refusal when an automatic reading ${eligible ? 'may still' : 'may no longer'} start`, async () => {
        let answer = (_response: Response) => {};
        speech = () => new Promise((resolve) => { answer = resolve; });
        let canStart = true;
        let reading: Promise<void> | undefined;
        await act(async () => {
            reading = tts.play('Hello.', { canStart: () => canStart });
            await requested;
        });
        expect(tts.isPlaying).toBe(true);
        canStart = eligible;
        await act(async () => {
            answer(refused());
            await reading;
        });
        expect(signals.map((signal) => signal.aborted)).toEqual([false]);
        expect(descriptions()).toEqual(eligible ? [REFUSAL] : []);
        expect(tts.isPlaying).toBe(false);
    });

    test('shows a failure of an automatic reading that started before it became ineligible', async () => {
        await act(async () => { useConfigStore.setState({ ttsChunkedMode: true }); });
        speech = async () => new Response('audio');
        let canStart = true;
        let scheduled = 0;
        beforeSchedule = () => {
            scheduled += 1;
            if (scheduled === 1) return;
            canStart = false;
            throw new Error('Audio output failed');
        };
        await act(async () => tts.play(longText, { canStart: () => canStart }));
        expect(scheduled).toBe(2);
        expect(descriptions()).toEqual(['Audio output failed']);
        expect(tts.isPlaying).toBe(false);
    });

    const stopWhilePending = async () => {
        let reading: Promise<void> | undefined;
        await act(async () => {
            reading = tts.play('Hello.');
            await requested;
        });
        await act(async () => {
            tts.stop();
            await reading;
        });
        expect(signals[0]?.aborted).toBe(true);
    };

    test('shows nothing when stopped while the request is pending', async () => {
        speech = (signal) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
        });
        await stopWhilePending();
        expect(descriptions()).toEqual([]);
    });

    test('shows nothing when stopped while the refusal is still arriving', async () => {
        speech = async (signal) => new Response(new ReadableStream({
            start(controller) {
                signal.addEventListener('abort', () => controller.error(new DOMException('Cancelled', 'AbortError')), { once: true });
            },
        }), { status: 500 });
        await stopWhilePending();
        expect(descriptions()).toEqual([]);
    });

    test('shows nothing for a reading replaced while its refusal is still arriving', async () => {
        speech = async (signal) => new Response(new ReadableStream({
            start(controller) {
                signal.addEventListener('abort', () => controller.error(new DOMException('Cancelled', 'AbortError')), { once: true });
            },
        }), { status: 500 });
        let first: Promise<void> | undefined;
        await act(async () => {
            first = tts.play('The first reply.');
            await requested;
        });
        speech = (signal) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
        });
        requested = new Promise((resolve) => { markRequested = resolve; });
        let second: Promise<void> | undefined;
        await act(async () => {
            second = other.play('The second reply.');
            await first;
            await requested;
        });
        expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
        expect(descriptions()).toEqual([]);
        expect(other.isPlaying).toBe(true);
        await act(async () => {
            other.stop();
            await second;
        });
    });
});
