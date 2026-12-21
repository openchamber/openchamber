import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useDictationAudioSource, type DictationAudioSource } from './dictation/use-dictation-audio-source';
import { startGuestMicrophone } from './guests/microphone';

const RATE = 16_000;
const BLOCK = 4096;
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; moto edge 50 pro) AppleWebKit/537.36 Chrome/150.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile/15E148 Safari/604.1';

class Stream {
    live = true;
    muted = false;
    constructor(readonly processing: boolean) {}
    stop() { this.live = false; }
    addEventListener() {}
    getTracks() { return [this]; }
    getAudioTracks() { return [this]; }
}

// What the device puts into an open microphone.
let sound: (processing: boolean) => number;
let refuse: (processing: boolean) => boolean;
let opened: Stream[];
let connected: Stream | null;
let process: ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null;

class Context {
    state = 'running';
    sampleRate = RATE;
    destination = {};
    close = async () => {};
    createMediaStreamSource = (stream: Stream) => ({
        connect: () => { connected = stream; },
        disconnect: () => { if (connected === stream) connected = null; },
    });
    createScriptProcessor = () => ({
        connect: () => {},
        disconnect: () => {},
        set onaudioprocess(next: typeof process) { process = next; },
    });
    createGain = () => ({ connect: () => {}, disconnect: () => {}, gain: { value: 1 } });
}

const record = async (seconds: number) => {
    for (let heard = 0; heard < seconds * RATE; heard += BLOCK) {
        const level = connected?.live ? sound(connected.processing) : 0;
        process?.({ inputBuffer: { getChannelData: () => new Float32Array(BLOCK).fill(level) } });
        for (let turn = 0; turn < 8; turn++) await Promise.resolve();
    }
};
const asked = () => opened.map((stream) => stream.processing);
const live = () => opened.filter((stream) => stream.live).map((stream) => stream.processing);

let dom: Window;
let root: Root;
let dictation: DictationAudioSource;
let conversation: DictationAudioSource;
let frames: Int16Array[];
let segments: string[];
let errors: string[];
const originalAgent = Object.getOwnPropertyDescriptor(globalThis.navigator, 'userAgent');
const originalContext = globalThis.AudioContext;

const useAgent = (value: string) => Object.defineProperty(globalThis.navigator, 'userAgent', { configurable: true, value });

const Probe = () => {
    const onError = (error: Error) => { errors.push(error.message); };
    dictation = useDictationAudioSource({ onPcmSegment: (segment) => { segments.push(segment); }, onError });
    conversation = useDictationAudioSource({ onFrame: (frame) => { frames.push(frame); }, onPcmSegment: () => {}, onError });
    return null;
};

beforeEach(async () => {
    opened = [];
    connected = null;
    process = null;
    frames = [];
    segments = [];
    errors = [];
    sound = () => 0.5;
    refuse = () => false;
    dom = new Window();
    Object.assign(dom, { AudioContext: Context });
    Object.assign(globalThis, { window: dom, document: dom.document, AudioContext: Context, IS_REACT_ACT_ENVIRONMENT: true });
    useAgent(ANDROID);
    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
        configurable: true,
        value: {
            getUserMedia: async ({ audio }: { audio: MediaTrackConstraints }) => {
                const processing = audio.echoCancellation === true;
                expect([audio.noiseSuppression, audio.autoGainControl]).toEqual([processing, processing]);
                if (refuse(processing)) throw new Error('Refused');
                const stream = new Stream(processing);
                opened.push(stream);
                return stream;
            },
        },
    });
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => root.render(<Probe />));
});

afterEach(async () => {
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    globalThis.AudioContext = originalContext;
    if (originalAgent) Object.defineProperty(globalThis.navigator, 'userAgent', originalAgent);
    else Reflect.deleteProperty(globalThis.navigator, 'userAgent');
});

test('a working Android microphone keeps its processing, also when it goes silent later', async () => {
    await dictation.start();
    await record(0.5);
    sound = () => 0;
    await record(5);
    expect(asked()).toEqual([true]);
});

test('a microphone switched off in the system is tried once without processing, then gets it back', async () => {
    sound = () => 0;
    await conversation.start();
    await record(10);
    expect(asked()).toEqual([true, false, true]);
    expect(live()).toEqual([true]);

    frames.length = 0;
    sound = () => 0.5;
    await record(0.5);
    expect(frames.at(-1)?.[0]).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await conversation.stop();
    expect(live()).toEqual([]);
});

test('an extension capture recovers the same way and releases every microphone', async () => {
    sound = () => 0;
    const heard: Float32Array[] = [];
    let lost = 0;
    const capture = await startGuestMicrophone({ sampleRate: RATE, onSamples: (samples) => heard.push(samples), onDeviceLost: () => { lost += 1; } });
    await record(10);
    expect(asked()).toEqual([true, false, true]);
    sound = () => 0.5;
    await record(0.5);
    expect(heard.at(-1)?.[0]).toBe(0.5);
    capture.stop();
    expect(live()).toEqual([]);
    expect(lost).toBe(0);
});

test('a track the browser reports as muted, and other systems, are left alone', async () => {
    sound = () => 0;
    await dictation.start();
    opened[0].muted = true;
    await record(5);
    expect(asked()).toEqual([true]);
    await dictation.stop();

    useAgent(IPHONE);
    await dictation.start();
    await record(5);
    expect(asked()).toEqual([true, true]);
});

test('a refused microphone without processing goes back to the processed one, and losing both ends the recording', async () => {
    sound = () => 0;
    refuse = (processing) => !processing;
    await dictation.start();
    await record(5);
    expect(asked()).toEqual([true, true]);
    expect(errors).toEqual([]);
    await dictation.stop();

    await dictation.start();
    refuse = () => true;
    await record(5);
    expect(errors).toEqual(['Microphone interrupted']);
});

test('stopping while the microphone is being reopened releases it', async () => {
    sound = () => 0;
    await dictation.start();
    const recording = record(1.1);
    while (opened[0].live) await Promise.resolve();
    expect(dictation.detachStream()).toBeUndefined();
    await dictation.stop();
    await recording;
    expect(live()).toEqual([]);
});

test('stopping before the reopening is refused does not ask for the microphone again', async () => {
    sound = () => 0;
    await dictation.start();
    const requests: boolean[] = [];
    let stopping: Promise<void> | undefined;
    refuse = (processing) => {
        requests.push(processing);
        stopping = dictation.stop();
        return true;
    };
    await record(2);
    await stopping;
    expect(requests).toEqual([false]);
    expect(errors).toEqual([]);
});

// Last: the page remembers the answer from here on.
test('a phone that records only zeros with processing carries on without it, and starts that way next time', async () => {
    sound = (processing) => (processing ? 0 : 0.5);
    await dictation.start();
    await record(5);
    expect(asked()).toEqual([true, false]);
    expect(live()).toEqual([false]);
    expect(segments.length).toBeGreaterThan(3);
    expect(segments.at(-1)).not.toBe(segments[0]);
    expect(errors).toEqual([]);
    await dictation.stop();

    await conversation.start();
    await record(5);
    expect(asked()).toEqual([true, false, false]);
});
