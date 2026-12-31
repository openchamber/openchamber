import { afterEach, beforeEach, describe, expect, spyOn, test, type Spy } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { DictationStreamSender } from '@/lib/dictation/dictation-stream-sender';
import { useDictation, type UseDictationResult } from './useDictation';

const node = () => ({ connect: () => {}, disconnect: () => {} });

class FakeAudioContext {
    state = 'running';
    sampleRate = 48_000;
    destination = node();
    resume() {
        return Promise.resolve();
    }
    close() {
        return closeResult;
    }
    createMediaStreamSource() {
        return node();
    }
    createScriptProcessor() {
        return processor = { ...node(), onaudioprocess: null };
    }
    createGain() {
        return { ...node(), gain: { value: 1 } };
    }
}

// Each getUserMedia call waits for the test to answer the permission prompt.
const prompts: Array<{ grant: () => void; deny: () => void }> = [];
const stoppedTracks: string[] = [];
const errors: Error[] = [];
let microphone: { onended: (() => void) | null } | undefined;
let processor: { onaudioprocess: ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null } | undefined;
let closeResult: Promise<void> = Promise.resolve();

let dom: Window;
let root: Root;
let mounted: boolean;
let dictation: UseDictationResult;
let restartStream: Spy<DictationStreamSender['restartStream']>;
let setIntervalSpy: ReturnType<typeof spyOn<typeof globalThis, 'setInterval'>>;

const Probe = () => {
    dictation = useDictation({ onError: (error) => errors.push(error) });
    return null;
};

const durationTimers = () => setIntervalSpy.mock.calls.filter(([, delay]) => delay === 1000).length;

beforeEach(async () => {
    prompts.length = 0;
    stoppedTracks.length = 0;
    errors.length = 0;
    closeResult = Promise.resolve();
    dom = new Window();
    Object.assign(dom, { AudioContext: FakeAudioContext });
    Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
        configurable: true,
        value: {
            getUserMedia: () => new Promise((resolve, reject) => {
                prompts.push({
                    grant: () => {
                        const track = { stop: () => stoppedTracks.push('track'), onended: null };
                        microphone = track;
                        resolve({ getTracks: () => [track], getAudioTracks: () => [track] });
                    },
                    deny: () => reject(new Error('Permission denied')),
                });
            }),
        },
    });
    restartStream = spyOn(DictationStreamSender.prototype, 'restartStream').mockResolvedValue(undefined);
    setIntervalSpy = spyOn(globalThis, 'setInterval');
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Probe />));
    mounted = true;
});

afterEach(async () => {
    if (mounted) {
        await act(async () => dictation.cancelDictation());
        await act(async () => root.unmount());
    }
    restartStream.mockRestore();
    setIntervalSpy.mockRestore();
    await dom.happyDOM.close();
});

const startWhilePromptOpen = () => {
    let started!: Promise<void>;
    act(() => {
        started = dictation.startDictation();
    });
    expect(prompts).toHaveLength(1);
    expect(dictation.status).toBe('starting');
    return started;
};

test('starts the dictation stream while the microphone prompt is still open', async () => {
    const started = startWhilePromptOpen();
    expect(restartStream).toHaveBeenCalledTimes(1);

    await act(async () => {
        prompts[0].grant();
        await started;
    });

    expect(dictation.status).toBe('recording');
    expect(durationTimers()).toBe(1);
});

for (const [ending, end] of [
    ['Cancel', () => dictation.cancelDictation()],
    ['Finish', () => dictation.confirmDictation()],
] as const) {
    test(`a microphone granted after ${ending} starts no timer or extra stream and leaves the next recording intact`, async () => {
        const started = startWhilePromptOpen();
        await act(async () => {
            await end();
        });
        expect(dictation.status).toBe('idle');

        await act(async () => {
            prompts[0].grant();
            await started;
        });

        expect(stoppedTracks).toEqual(['track']);
        expect(durationTimers()).toBe(0);
        expect(restartStream).toHaveBeenCalledTimes(1);
        expect(dictation.status).toBe('idle');
        expect(errors).toEqual([]);

        await act(async () => {
            const next = dictation.startDictation();
            prompts[1].grant();
            await next;
        });

        expect(dictation.status).toBe('recording');
        expect(durationTimers()).toBe(1);
        expect(restartStream).toHaveBeenCalledTimes(2);
    });
}

test('a microphone denied after Cancel reports no error', async () => {
    const started = startWhilePromptOpen();
    await act(async () => {
        await dictation.cancelDictation();
    });

    await act(async () => {
        prompts[0].deny();
        await started;
    });

    expect(errors).toEqual([]);
    expect(dictation.error).toBeNull();
    expect(dictation.status).toBe('idle');
});

test('a denied microphone reports nothing new after Cancel while the audio context closes slowly', async () => {
    let releaseClose!: () => void;
    closeResult = new Promise((resolve) => {
        releaseClose = resolve;
    });
    const started = startWhilePromptOpen();

    await act(async () => {
        prompts[0].deny();
        await Promise.resolve();
    });
    await act(async () => {
        await dictation.cancelDictation();
    });
    const reported = errors.length;
    const shown = dictation.error;
    await act(async () => {
        releaseClose();
        await started;
    });

    expect(errors).toHaveLength(reported);
    expect(dictation.error).toBe(shown);
    expect(dictation.status).toBe('idle');
});

test('a microphone granted after unmount is released and starts no timer or new stream', async () => {
    const started = startWhilePromptOpen();
    await act(async () => root.unmount());
    mounted = false;

    prompts[0].grant();
    await started;

    expect(stoppedTracks).toEqual(['track']);
    expect(durationTimers()).toBe(0);
    expect(restartStream).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
});

test('a microphone that ends mid-recording stops the count and keeps what was recorded for a retry', async () => {
    const started = startWhilePromptOpen();
    await act(async () => {
        prompts[0].grant();
        await started;
    });
    await act(async () => {
        processor?.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.5) } });
        microphone?.onended?.();
    });

    expect(dictation.status).toBe('failed');
    expect(stoppedTracks).toEqual(['track']);
    expect(errors.map((error) => error.message)).toEqual(['Microphone interrupted']);

    const finish = spyOn(DictationStreamSender.prototype, 'finish').mockResolvedValue({ dictationId: 'd', text: 'kept words' });
    let text: string | null = null;
    await act(async () => {
        text = await dictation.retryFailedDictation();
    });
    finish.mockRestore();
    expect(text).toBe('kept words');
});

test('a microphone that ends while the server is still answering the start fails the recording', async () => {
    let answer!: () => void;
    restartStream.mockImplementation(() => new Promise<void>((resolve) => { answer = resolve; }));
    const started = startWhilePromptOpen();
    await act(async () => {
        prompts[0].grant();
        await Promise.resolve();
    });
    expect(restartStream).toHaveBeenCalledTimes(1);
    await act(async () => {
        processor?.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.5) } });
        microphone?.onended?.();
    });
    expect(dictation.status).toBe('failed');
    expect(stoppedTracks).toEqual(['track']);

    await act(async () => {
        answer();
        await started;
    });
    expect(dictation.status).toBe('failed');
    expect(errors).toHaveLength(1);
});

describe('the screen of a phone browser', () => {
    const held = new Set<string>();
    let requests = 0;
    let visibility: DocumentVisibilityState = 'visible';

    const openIn = (surface: 'mobile' | 'desktop', capacitor?: { getPlatform: () => string; isNativePlatform: () => boolean }) => {
        held.clear();
        requests = 0;
        visibility = 'visible';
        Object.assign(dom, { __OPENCHAMBER_SURFACE__: surface, Capacitor: capacitor });
        Object.defineProperty(dom.document, 'visibilityState', { configurable: true, get: () => visibility });
        Object.defineProperty(globalThis.navigator, 'wakeLock', {
            configurable: true,
            value: {
                request: async (type: string) => {
                    const id = `${type} ${++requests}`;
                    held.add(id);
                    return {
                        get released() { return !held.has(id); },
                        release: async () => { held.delete(id); },
                    };
                },
            },
        });
    };
    const record = async () => {
        const started = startWhilePromptOpen();
        await act(async () => {
            prompts[0].grant();
            await started;
        });
    };
    const turn = (next: DocumentVisibilityState) => act(async () => {
        visibility = next;
        if (next === 'hidden') held.clear();
        dom.document.dispatchEvent(new dom.Event('visibilitychange'));
    });

    afterEach(() => { Reflect.deleteProperty(globalThis.navigator, 'wakeLock'); });

    for (const [ending, end] of [
        ['Finish', () => dictation.confirmDictation()],
        ['Cancel', () => dictation.cancelDictation()],
        ['a lost microphone', async () => microphone?.onended?.()],
        ['leaving', async () => { root.unmount(); mounted = false; }],
    ] as const) {
        test(`stays on while recording and is let go on ${ending}`, async () => {
            openIn('mobile');
            await record();
            expect([...held]).toEqual(['screen 1']);

            await act(async () => { await end(); });
            expect(held.size).toBe(0);

            await turn('visible');
            expect(held.size).toBe(0);
        });
    }

    test('is held again when the tab comes back during a recording', async () => {
        openIn('mobile');
        await record();
        await turn('hidden');
        expect(held.size).toBe(0);
        await turn('visible');
        expect([...held]).toEqual(['screen 2']);
    });

    test('is left alone on the desktop layout and in the native apps', async () => {
        openIn('desktop');
        await record();
        expect(requests).toBe(0);
        await act(async () => dictation.cancelDictation());

        openIn('mobile', { getPlatform: () => 'android', isNativePlatform: () => true });
        await act(async () => {
            const started = dictation.startDictation();
            prompts[1].grant();
            await started;
        });
        expect(dictation.status).toBe('recording');
        expect(requests).toBe(0);
    });

    test('does not stop dictation in a browser that cannot hold it', async () => {
        openIn('mobile');
        Reflect.deleteProperty(globalThis.navigator, 'wakeLock');
        await record();
        expect(dictation.status).toBe('recording');
        expect(errors).toEqual([]);
    });
});
