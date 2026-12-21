import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { z } from 'zod';
import { isCapacitorApp } from '@/lib/platform';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useConfigStore } from '@/stores/useConfigStore';
import { buildTTSRequestBody } from '@/hooks/useServerTTS';
import { browserVoiceService } from './browserVoiceService';
import { finishReading, startReading } from './activeReading';
import { sanitizeForTTS } from './summarize';
import { languageVoiceRequest } from './languageVoices';

interface NativeAudio {
    start(params: { id: string }): Promise<void>;
    stop(params: { id: string }): Promise<void>;
    play(params: { id: string; playbackId: string; audio: string; volume: number }): Promise<void>;
    stopPlayback(params: { id: string }): Promise<void>;
    addListener(event: string, listener: (value: unknown) => void): Promise<PluginListenerHandle>;
}

const native = registerPlugin<NativeAudio>('VoiceConversation');
const pcm = z.object({ id: z.string(), pcm: z.string().max(32768) });
const playback = z.object({ id: z.string(), playbackId: z.string(), status: z.enum(['ended', 'error']) });
const change = z.object({ id: z.string(), state: z.enum(['paused', 'ended']) });

export const decodePcm = (encoded: string) => new Int16Array(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);

function encodeAudio(data: ArrayBuffer) {
    const bytes = new Uint8Array(data);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
}

async function synthesize(text: string, signal: AbortSignal) {
    const config = useConfigStore.getState();
    const { voiceProvider, speechRate: speed } = config;
    const language = config.ttsFollowTextLanguage ? 'auto' : undefined;
    const custom = voiceProvider === 'openai-compatible';
    const [path, body] = voiceProvider === 'local'
        ? ['/api/dictation/tts/speak', { text, model: config.localTtsModelId, speakerId: config.localTtsVoiceId, speed, pitch: config.speechPitch, language, ...languageVoiceRequest('local', language) }]
        : voiceProvider === 'opencode'
            ? ['/api/voice/opencode/speech', { text, model: config.opencodeTtsModel, voice: config.opencodeTtsVoice || undefined }]
            : voiceProvider === 'say'
                ? ['/api/tts/say/speak', { text, voice: config.sayVoice, rate: Math.round(speed * 200), language, ...languageVoiceRequest('say', language) }]
                : ['/api/tts/speak', buildTTSRequestBody(text, custom ? {
                    speed, voice: config.openaiCompatibleVoice, baseURL: config.openaiCompatibleUrl,
                    model: config.openaiCompatibleTtsModel, endpointPath: config.openaiCompatibleTtsEndpointPath,
                    keyProvider: config.openaiCompatibleKeyProvider,
                } : { speed, voice: config.openaiVoice }, config)];
    const response = await runtimeFetch(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    });
    if (!response.ok) throw new Error(`Speech: ${response.status}`);
    return response.arrayBuffer();
}

const sentences = (text: string) => Array.from(
    new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text), x => x.segment.trim(),
).filter(Boolean);
const cleanText = (text: string) => {
    const config = useConfigStore.getState();
    return sanitizeForTTS(text.replace(/```[\s\S]*?(?:```|$)/g, ''), config.voiceProvider === 'local' ? config.localTtsModelId : undefined);
};

export function conversationAudio(onFrame: (frame: Int16Array) => void, onState: (state: 'ended' | 'paused') => void) {
    const id = crypto.randomUUID();
    const mobile = isCapacitorApp();
    const listeners: PluginListenerHandle[] = [];
    let disposed = false;
    let context: AudioContext | undefined;
    let source: AudioBufferSourceNode | undefined;
    let reading: AbortController | undefined;
    let prepared: { key: string; sentence: string; controller: AbortController; bytes: Promise<ArrayBuffer> } | undefined;
    const prepare = (key: string, text: string) => {
        if (disposed || prepared?.key === key || useConfigStore.getState().voiceProvider !== 'local') return;
        const sentence = sentences(cleanText(text.slice(0, 1500)))[0];
        if (!sentence || !/[.!?…。！？]$/u.test(sentence)) return;
        prepared?.controller.abort();
        const controller = new AbortController();
        const bytes = synthesize(sentence, controller.signal);
        void bytes.catch(() => {});
        prepared = { key, sentence, controller, bytes };
    };
    let playing: { key: string; resolve: () => void; reject: (reason: Error) => void } | undefined;
    const interrupt = () => {
        prepared?.controller.abort();
        prepared = undefined;
        if (!reading) return;
        reading.abort();
        reading = undefined;
        source?.stop();
        source = undefined;
        if (mobile) void native.stopPlayback({ id }).catch(() => onState('paused'));
        browserVoiceService.cancelSpeech();
        playing?.resolve();
        playing = undefined;
    };
    const warmup = new AbortController();
    const start = async () => {
        const config = useConfigStore.getState();
        if (config.voiceProvider === 'local') {
            if (config.localTtsModelId === 'holos-uk-v1') void synthesize('Привіт.', warmup.signal).catch(() => {});
            if (config.localTtsModelId === 'qwen3-tts-0.6b') void synthesize('Hello.', warmup.signal).catch(() => {});
        }
        if (!mobile) {
            context = new AudioContext();
            await context.resume();
            return;
        }
        const listen = async (name: string, handler: (value: unknown) => void) => {
            const listener = await native.addListener(name, handler);
            if (disposed) await listener.remove();
            else listeners.push(listener);
        };
        await Promise.all([
            listen('pcm', value => {
                const parsed = pcm.safeParse(value);
                if (!disposed && parsed.success && parsed.data.id === id) onFrame(decodePcm(parsed.data.pcm));
            }),
            listen('state', value => {
                const parsed = change.safeParse(value);
                if (!disposed && parsed.success && parsed.data.id === id) onState(parsed.data.state);
            }),
            listen('playback', value => {
                const parsed = playback.safeParse(value);
                if (!parsed.success || parsed.data.id !== id || playing?.key !== parsed.data.playbackId) return;
                if (parsed.data.status === 'ended') playing.resolve();
                else playing.reject(new Error('Playback failed'));
            }),
        ]);
        if (disposed) return;
        await native.start({ id });
        if (disposed) await native.stop({ id });
    };
    const play = async (bytes: ArrayBuffer, signal: AbortSignal) => {
        if (mobile) {
            const playbackId = crypto.randomUUID();
            await new Promise<void>((resolve, reject) => {
                playing = { key: playbackId, resolve, reject };
                void native.play({ id, playbackId, audio: encodeAudio(bytes), volume: useConfigStore.getState().speechVolume }).catch(reject);
            });
            playing = undefined;
        } else if (context) {
            const buffer = await context.decodeAudioData(bytes);
            if (signal.aborted) return;
            const node = context.createBufferSource();
            const gain = context.createGain();
            gain.gain.value = useConfigStore.getState().speechVolume;
            node.buffer = buffer;
            node.connect(gain).connect(context.destination);
            source = node;
            await new Promise<void>(resolve => {
                node.onended = () => resolve();
                node.start();
            });
            node.disconnect();
            gain.disconnect();
            if (source === node) source = undefined;
        }
    };
    const speak = async (key: string, text: string, onSentence: (value: string) => void) => {
        const clean = cleanText(text);
        if (!clean || disposed) return;
        const parts = sentences(clean);
        const first = prepared;
        prepared = undefined;
        const reuse = first?.key === key && first.sentence === parts[0] && useConfigStore.getState().voiceProvider === 'local';
        if (!reuse) first?.controller.abort();
        const token = startReading(key, interrupt);
        const controller = reuse ? first.controller : new AbortController();
        reading = controller;
        const { signal } = controller;
        try {
            const config = useConfigStore.getState();
            if (config.voiceProvider === 'browser') {
                onSentence(clean);
                await new Promise<void>((resolve, reject) => {
                    signal.addEventListener('abort', () => resolve(), { once: true });
                    void browserVoiceService.speakText(clean, navigator.language, resolve, {
                        rate: config.speechRate, pitch: config.speechPitch, volume: config.speechVolume,
                        voiceName: config.browserVoice || undefined,
                        beforePlayback: async () => signal.throwIfAborted(),
                        onError: () => reject(new Error('Speech failed')),
                    }).catch(reject);
                });
                return;
            }
            let next = reuse ? first.bytes : synthesize(parts[0], signal);
            for (const [index, sentence] of parts.entries()) {
                const bytes = await next;
                if (signal.aborted) return;
                onSentence(sentence);
                const playingNow = play(bytes, signal);
                if (index + 1 < parts.length) {
                    next = synthesize(parts[index + 1], signal);
                    void next.catch(() => {});
                }
                await playingNow;
                if (signal.aborted) return;
            }
        } finally {
            if (reading === controller) reading = undefined;
            finishReading(token);
        }
    };
    return { start, speak, prepare, interrupt, close() {
        disposed = true;
        warmup.abort();
        interrupt();
        if (mobile) void native.stop({ id }).catch(() => {});
        for (const listener of listeners) void listener.remove();
        void context?.close();
    } };
}
