import { create } from 'zustand';
import { getDictationStartOptions, type UseDictationResult } from '@/hooks/useDictation';
import { dictationClient } from '@/lib/dictation/dictation-client';
import { DictationStreamSender } from '@/lib/dictation/dictation-stream-sender';
import { int16ToBase64, type DictationAudioSource, type DictationLevelListener } from '@/lib/dictation/use-dictation-audio-source';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { isCapacitorApp } from '@/lib/platform';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSelectionStore } from '@/sync/selection-store';
import { abortCurrentOperation } from '@/sync/session-actions';
import { stopActiveReading } from './activeReading';
import { claimReplyForAutoRead } from '@/lib/messages/autoReadClaims';
import { conversationAudio, decodePcm } from './conversationAudio';
import { resemblesPlayback, speechTurns } from './speechTurns';

const instruction = `The next user message is a transcript from conversation mode. You receive text only and cannot hear or judge the actual audio. For that message only, answer like a person talking to them. Lead with the answer, usually in one to three short sentences in their language. Keep working with tools as usual. Avoid code blocks, URLs, paths, tables and markup in your spoken reply. Explain what changed in plain speech. If you need a decision, ask one short question and wait. Resume your normal style for subsequent typed messages.`;

export type Phase = 'starting' | 'listening' | 'speaking' | 'transcribing' | 'working' | 'reading' | 'paused' | 'failed';
export interface ConversationTarget { sessionId: string | null; directory: string | null }
export const useConversationOwner = create<{ owner: Conversation | null }>(() => ({ owner: null }));

export function prefersConversation() {
    try { return localStorage.getItem('openchamber.conversation') === 'true'; } catch { return false; }
}

export function rememberConversation(enabled: boolean) {
    try { localStorage.setItem('openchamber.conversation', String(enabled)); } catch { return; }
}

export class Conversation {
    startedAt = Date.now();
    private readonly current = captureRuntimeInstance();
    private readonly runtimeKey = getRuntimeKey();
    private readonly subscriptions: (() => void)[] = [];
    private readonly levels = new Set<DictationLevelListener>();
    private readonly senders = new Set<DictationStreamSender>();
    private audio?: ReturnType<typeof conversationAudio>;
    private worker?: Worker;
    private backlog = 0;
    private queue = Promise.resolve();
    private phase: Phase = 'starting';
    private generation = 0;
    private replyGeneration = 0;
    private lastSpoken = '';
    private echoUntil = 0;
    private prompt?: string;
    private readonly draft?: ReturnType<typeof useSessionUIStore.getState>['newSessionDraft'];
    private ended = false;
    private busy = false;
    private capturing = false;
    private pending = 0;
    private echo = '';

    constructor(
        readonly target: ConversationTarget,
        private readonly mic: DictationAudioSource,
        private readonly update: (phase: Phase | null) => void,
    ) {
        if (!target.sessionId) this.draft = useSessionUIStore.getState().newSessionDraft;
    }

    private sameDraft(next: ReturnType<typeof useSessionUIStore.getState>['newSessionDraft']) {
        return next.open && this.draft?.draftId === next.draftId && this.draft.target === next.target
            && this.draft.directoryOverride === next.directoryOverride && this.draft.selectedProjectId === next.selectedProjectId;
    }

    private set(phase: Phase) {
        if (this.ended) return;
        this.phase = phase;
        this.update(phase);
    }

    subscribeLevel = (listener: DictationLevelListener) => {
        this.levels.add(listener);
        return () => { this.levels.delete(listener); };
    };

    private release() {
        this.generation++;
        this.replyGeneration++;
        this.worker?.terminate();
        this.worker = undefined;
        this.audio?.close();
        this.audio = undefined;
        void this.mic.stop();
        for (const sender of this.senders) sender.clearAll();
        this.senders.clear();
        this.backlog = this.pending = 0;
        this.queue = Promise.resolve();
        this.lastSpoken = this.echo = '';
        this.capturing = false;
        this.prompt = undefined;
    }

    stopAgent() {
        if (!this.ended && this.busy && this.target.sessionId) void abortCurrentOperation(this.target.sessionId, { resume: true });
    }

    switchToDictation() {
        rememberConversation(false);
        this.end();
    }

    end = () => {
        if (this.ended) return;
        this.ended = true;
        this.release();
        for (const dispose of this.subscriptions) dispose();
        if (useConversationOwner.getState().owner === this) useConversationOwner.setState({ owner: null });
        this.update(null);
    };

    pause = (failed = false) => {
        this.release();
        this.set(failed ? 'failed' : 'paused');
    };

    start(takeRecording?: UseDictationResult['takeRecording']) {
        useConversationOwner.getState().owner?.end();
        useConversationOwner.setState({ owner: this });
        const visibility = () => {
            if (document.hidden && !isCapacitorApp()) this.pause();
        };
        document.addEventListener('visibilitychange', visibility);
        window.addEventListener('pagehide', this.end);
        this.subscriptions.push(
            () => document.removeEventListener('visibilitychange', visibility),
            () => window.removeEventListener('pagehide', this.end),
            subscribeRuntimeEndpointWillChange(this.end),
            useSessionUIStore.subscribe(state => {
                if (this.target.sessionId) {
                    if (state.currentSessionId && state.currentSessionId !== this.target.sessionId) this.end();
                } else if (!this.sameDraft(state.newSessionDraft)) {
                    this.end();
                }
            }),
            dictationClient.subscribeConnectionStatus(connected => {
                if (connected) for (const sender of this.senders) {
                    if (sender.getDictationId()) void sender.resumeStream().catch(() => {});
                }
            }),
        );
        this.resume(takeRecording);
    }

    resume(takeRecording?: UseDictationResult['takeRecording']) {
        if (this.ended || !this.current() || this.worker) return;
        this.startedAt = Date.now();
        this.set('starting');
        stopActiveReading();
        const epoch = this.generation;
        const valid = () => !this.ended && this.current() && epoch === this.generation;
        const fail = () => { if (valid()) this.pause(true); };
        try {
            const worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
            this.worker = worker;
            const audio = conversationAudio(frame => { if (valid()) this.accept(frame); }, state => {
                if (!valid()) return;
                if (state === 'ended') this.end();
                else this.pause();
            });
            this.audio = audio;
            const mobile = isCapacitorApp();
            const { chunks, stream } = takeRecording?.(!mobile) ?? { chunks: [] };
            const started = Promise.all([audio.start(), mobile ? true : this.mic.start(stream)]);
            void started.catch(fail);
            let remaining = 0;
            const detect = speechTurns(() => {
                this.echo = this.phase === 'reading' || performance.now() < this.echoUntil ? this.lastSpoken : '';
                this.capturing = true;
                this.prompt = undefined;
                this.interrupt();
                this.set('speaking');
            }, pcm => {
                this.capturing = false;
                this.enqueue(pcm, this.echo);
            });
            worker.onerror = fail;
            worker.onmessage = ({ data }) => {
                if (!valid()) return;
                if (data === 'error') return fail();
                if (data === 'consumed') { this.backlog--; return; }
                if (data === 'ready') {
                    void started.then(([, live]) => {
                        if (!valid()) return;
                        if (!live) return fail();
                        if (this.phase === 'starting') this.set('listening');
                    }).catch(fail);
                    return;
                }
                try {
                    remaining -= 512;
                    detect(data.frame, data.probability, remaining > 0);
                } catch { fail(); }
            };
            for (const chunk of chunks) {
                const frame = decodePcm(chunk);
                remaining += frame.length;
                worker.postMessage(frame);
                this.backlog++;
            }
        } catch { fail(); }
    }

    accept(frame: Int16Array) {
        if (!this.worker) return;
        if (this.backlog > 128) return this.pause(true);
        let peak = 0;
        for (const value of frame) peak = Math.max(peak, Math.abs(value));
        for (const listener of this.levels) listener(peak / 32768);
        this.backlog++;
        this.worker.postMessage(frame);
    }

    private enqueue(samples: Int16Array, echo: string) {
        if (this.pending >= 4) return this.pause(true);
        this.pending++;
        this.set('transcribing');
        const epoch = this.generation;
        const valid = () => epoch === this.generation && !this.ended && this.current();
        this.queue = this.queue.then(async () => {
            if (!valid()) return;
            const options = getDictationStartOptions();
            delete options.correct;
            const sender = new DictationStreamSender({ client: dictationClient, getStartOptions: () => options });
            this.senders.add(sender);
            try {
                await sender.restartStream();
                if (!valid()) return;
                for (let i = 0; i < samples.length; i += 16000) {
                    sender.enqueueSegment(int16ToBase64(samples.subarray(i, i + 16000)));
                }
                const { text } = await sender.finish(sender.getFinalSeq());
                if (valid() && !resemblesPlayback(text, echo)) await this.send(text.trim(), valid);
            } finally {
                sender.clearAll();
                this.senders.delete(sender);
            }
            if (valid() && --this.pending === 0 && !this.capturing && this.phase === 'transcribing') {
                this.set(this.busy || this.prompt ? 'working' : 'listening');
            }
        }).catch(() => { if (valid()) this.pause(true); });
    }

    private async send(text: string, valid: () => boolean) {
        const { currentProviderId, currentModelId, currentAgentName, currentVariant } = useConfigStore.getState();
        const { sessionId, directory } = this.target;
        const ui = useSessionUIStore.getState();
        if (sessionId ? sessionId !== ui.currentSessionId : !this.sameDraft(ui.newSessionDraft)) {
            return this.end();
        }
        if (!currentProviderId || !currentModelId) throw new Error('No model');
        const agent = (sessionId && useSelectionStore.getState().getSessionAgentPick(sessionId)) || currentAgentName;
        await ui.sendMessage(text, currentProviderId, currentModelId, agent || undefined, undefined, undefined,
            [{ synthetic: true, text: instruction }], currentVariant, 'normal', {
                userInitiated: true, queuedGoal: null, slashRoute: { kind: 'prompt' }, isCurrentRuntime: valid,
                delivery: this.busy ? 'steer' : undefined,
                target: sessionId && directory ? { runtimeKey: this.runtimeKey, sessionId, directory } : undefined,
                sessionId: sessionId ?? undefined,
                draftSnapshot: sessionId ? undefined : ui.newSessionDraft,
                progress: {
                    sessionMinted: (id, path) => {
                        this.target.sessionId = id;
                        if (path) this.target.directory = path;
                    },
                    messageMinted: id => { if (valid()) this.prompt = id; },
                },
            });
    }

    interrupt() {
        this.replyGeneration++;
        this.audio?.interrupt();
        this.echoUntil = performance.now() + 550;
    }

    activity(busy: boolean, blocked: boolean) {
        this.busy = busy;
        if (blocked && this.worker) this.pause();
        else if (this.phase === 'working' || this.phase === 'listening') this.set(busy ? 'working' : 'listening');
    }

    prepare(id: string, text: string) {
        if (this.prompt && !this.capturing) this.audio?.prepare(id, text);
    }

    reply(promptId: string, id: string, text: string) {
        if (this.prompt !== promptId || !this.audio) return false;
        this.prompt = undefined;
        if (this.capturing || this.pending > 1) return false;
        const version = ++this.replyGeneration;
        const current = () => version === this.replyGeneration;
        const audio = this.audio;
        void claimReplyForAutoRead(id).catch(() => true).then(claimed => {
            if (!claimed || !current()) return;
            return audio.speak(id, text, sentence => {
                if (!current()) return;
                this.lastSpoken = sentence;
                this.set('reading');
            });
        }).then(() => {
            if (!current()) return;
            this.echoUntil = performance.now() + 550;
            this.set('listening');
        }).catch(() => { if (current()) this.pause(true); });
        return true;
    }
}
