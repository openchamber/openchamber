import { create } from 'zustand';
import { getDictationStartOptions, type UseDictationResult } from '@/hooks/useDictation';
import { dictationClient } from '@/lib/dictation/dictation-client';
import { DictationStreamSender } from '@/lib/dictation/dictation-stream-sender';
import { int16ToBase64, type DictationAudioSource, type DictationLevelListener } from '@/lib/dictation/use-dictation-audio-source';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { isCapacitorApp } from '@/lib/platform';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { captureChatDraftVisit } from '@/sync/draft-creation';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSelectionStore } from '@/sync/selection-store';
import { abortCurrentOperation } from '@/sync/session-actions';
import { stopActiveReading, stopReadingUnderKey } from './activeReading';
import type { LatestReplyRecord } from '@/lib/messages/latestReply';
import type { Part } from '@/lib/opencode/model';
import { ConversationSpeech, spokenText, visibleSpeech, type SpokenUpdate, type VoicePublications } from './conversationSpeech';
import { claimReplyForAutoRead } from '@/lib/messages/autoReadClaims';
import { conversationAudio, decodePcm } from './conversationAudio';
import { conversationVocabulary, resemblesPlayback, speechTurns } from './speechTurns';

const instruction = `The next user message is a transcript from conversation mode. You receive text only and cannot hear or judge the actual audio. For that message only, answer like a person talking to them. Lead with the answer, usually in one to three short sentences in their language. Keep working with tools as usual. Avoid code blocks, URLs, paths, tables and markup in your spoken reply. Explain what changed in plain speech. If you need a decision, ask one short question and wait. Resume your normal style for subsequent typed messages.`;

export type Phase = 'starting' | 'listening' | 'speaking' | 'transcribing' | 'working' | 'reading' | 'paused' | 'failed' | 'finishing' | 'draftFailed';
export interface ConversationTarget { sessionId: string | null; directory: string | null }
export const useConversationOwner = create<{ owner: Conversation | null }>(() => ({ owner: null }));

function voiceSelection(sessionId: string | null) {
    const config = useConfigStore.getState();
    const selection = useSelectionStore.getState();
    const pick = sessionId ? selection.getSessionModelPick(sessionId) : null;
    return {
        provider: pick?.providerId ?? config.currentProviderId,
        model: pick?.modelId ?? config.currentModelId,
        agent: (sessionId && selection.getSessionAgentPick(sessionId)) || config.currentAgentName,
        variant: config.currentVariant,
    };
}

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
    private recording?: DictationStreamSender;
    private readonly turns: { sender: DictationStreamSender; echo: string }[] = [];
    private finishing = false;
    private get pending() { return this.turns.length; }
    saveDraft?: (text: string) => void;
    private phase: Phase = 'starting';
    private generation = 0;
    private replyGeneration = 0;
    private readonly speech = new ConversationSpeech();
    private readonly readings: SpokenUpdate[] = [];
    private reading?: SpokenUpdate;
    private requestKey?: string;
    private announcing = false;
    private interrupted = false;
    private lastSpoken = '';
    private vocabulary = '';
    private echoUntil = 0;
    private prompt?: string;
    private readonly draft?: ReturnType<typeof useSessionUIStore.getState>['newSessionDraft'];
    private readonly chatVisit?: () => boolean;
    private ended = false;
    private busy = false;
    private blocked = false;
    private capturing = false;
    private muted = false;
    private echo = '';
    private selection: ReturnType<typeof voiceSelection>;

    constructor(
        readonly target: ConversationTarget,
        private readonly mic: DictationAudioSource,
        private readonly update: (phase: Phase | null, muted: boolean) => void,
    ) {
        this.selection = voiceSelection(target.sessionId);
        if (!target.sessionId) this.draft = useSessionUIStore.getState().newSessionDraft;
        if (this.draft?.target === 'chat') this.chatVisit = captureChatDraftVisit();
    }

    canSwitch() {
        return !this.ended && !this.finishing && !this.capturing && !this.pending && this.phase !== 'starting';
    }

    canResume() {
        return !this.ended && !this.finishing && !this.blocked && !this.requestKey;
    }

    private sameDraft(next: ReturnType<typeof useSessionUIStore.getState>['newSessionDraft']) {
        return next.open && this.chatVisit?.() !== false && this.draft?.draftId === next.draftId && this.draft.target === next.target
            && this.draft.directoryOverride === next.directoryOverride && this.draft.selectedProjectId === next.selectedProjectId;
    }

    private set(phase: Phase) {
        if (this.ended) return;
        this.phase = phase;
        this.update(phase, this.muted);
    }

    subscribeLevel = (listener: DictationLevelListener) => {
        this.levels.add(listener);
        return () => { this.levels.delete(listener); };
    };

    private release() {
        this.generation++;
        this.replyGeneration++;
        this.readings.length = 0;
        this.reading = undefined;
        if (this.requestKey) stopReadingUnderKey(this.requestKey);
        this.announcing = false;
        this.worker?.terminate();
        this.worker = undefined;
        this.audio?.close();
        this.audio = undefined;
        void this.mic.stop();
        for (const sender of this.senders) sender.clearAll();
        this.senders.clear();
        this.backlog = this.turns.length = 0;
        this.recording = undefined;
        this.lastSpoken = this.echo = '';
        this.vocabulary = '';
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

    finish = () => {
        if (this.ended || this.finishing) return;
        if (!this.worker) return this.end();
        this.finishing = true;
        this.set('finishing');
        this.interrupt();
        this.audio?.close();
        this.audio = undefined;
        void this.mic.stop();
        this.worker.postMessage('finish');
    };

    retryDraft = () => {
        if (this.ended || this.phase !== 'draftFailed') return;
        this.set('finishing');
        void this.transcribe();
    };

    end = () => {
        if (this.ended) return;
        this.ended = true;
        this.release();
        for (const dispose of this.subscriptions) dispose();
        if (useConversationOwner.getState().owner === this) useConversationOwner.setState({ owner: null });
        this.update(null, false);
    };

    toggleMute() {
        this.muted = !this.muted;
        this.set(this.phase);
    }

    pause = (failed = false) => {
        if (this.finishing) return;
        this.release();
        this.set(failed ? 'failed' : 'paused');
    };

    start(takeRecording?: UseDictationResult['takeRecording'], paused = false, muted = false) {
        this.muted = muted;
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
                if (!this.target.sessionId && !this.sameDraft(state.newSessionDraft)) this.end();
                if (this.target.sessionId && state.currentSessionId === this.target.sessionId && state.currentSessionDirectory) {
                    this.target.directory = state.currentSessionDirectory;
                }
            }),
            useConfigStore.subscribe((state, previous) => {
                if (this.target.sessionId !== useSessionUIStore.getState().currentSessionId) return;
                if (state.currentProviderId !== previous.currentProviderId || state.currentModelId !== previous.currentModelId
                    || state.currentAgentName !== previous.currentAgentName || state.currentVariant !== previous.currentVariant) {
                    this.selection = voiceSelection(this.target.sessionId);
                }
            }),
            dictationClient.subscribeConnectionStatus(connected => {
                if (connected) for (const sender of this.senders) {
                    if (sender.getDictationId()) void sender.resumeStream().catch(() => {});
                }
            }),
        );
        if (paused) this.set('paused');
        else this.resume(takeRecording);
    }

    resume(takeRecording?: UseDictationResult['takeRecording']) {
        if (!this.canResume() || !this.current() || this.worker) return;
        this.startedAt = Date.now();
        this.interrupted = false;
        this.set('starting');
        stopActiveReading();
        const epoch = this.generation;
        const valid = () => !this.ended && this.current() && epoch === this.generation;
        const fail = () => {
            if (!valid()) return;
            if (this.finishing) finishCapture();
            else this.pause(true);
        };
        let finishCapture = this.end;
        try {
            const worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
            this.worker = worker;
            const audio = conversationAudio(frame => { if (valid()) this.accept(frame); }, state => {
                if (!valid()) return;
                if (state === 'ended') this.finish();
                else this.pause();
            });
            this.audio = audio;
            const mobile = isCapacitorApp();
            const { chunks, stream } = takeRecording?.(!mobile) ?? { chunks: [] };
            const started = Promise.all([audio.start(), mobile ? true : this.mic.start(stream)]);
            let live = false;
            let received = false;
            const listen = () => {
                if (valid() && live && received && this.phase === 'starting') this.set(this.busy ? 'working' : 'listening');
            };
            void started.then(([, active]) => {
                if (!active) return fail();
                live = true;
                listen();
            }).catch(fail);
            let remaining = 0;
            const detect = speechTurns(() => {
                this.echo = this.phase === 'reading' || performance.now() < this.echoUntil ? this.lastSpoken : '';
                this.capturing = true;
                this.interrupted = true;
                this.prompt = undefined;
                this.interrupt();
                if (!this.finishing) this.set('speaking');
            }, (pcm, final) => this.enqueue(pcm, final));
            finishCapture = () => {
                worker.terminate();
                this.worker = undefined;
                detect.finish();
                if (!this.pending) this.end();
            };
            worker.onerror = fail;
            worker.onmessage = ({ data }) => {
                if (!valid()) return;
                if (data === 'finished') return finishCapture();
                if (data === 'error') return fail();
                if (data === 'consumed') { this.backlog--; return; }
                if (data === 'ready') return;
                try {
                    if (!received) {
                        received = true;
                        listen();
                    }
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
        if (!this.worker || this.finishing) return;
        if (this.backlog > 128) return this.pause(true);
        if (this.muted) frame = new Int16Array(frame.length);
        let peak = 0;
        for (const value of frame) peak = Math.max(peak, Math.abs(value));
        for (const listener of this.levels) listener(peak / 32768);
        this.backlog++;
        this.worker.postMessage(frame);
    }

    private enqueue(samples: Int16Array, final: boolean) {
        if (!this.recording) {
            const options = getDictationStartOptions();
            delete options.correct;
            if (options.provider === 'local') options.localVocabulary = this.vocabulary;
            this.recording = new DictationStreamSender({ client: dictationClient, getStartOptions: () => options });
            this.senders.add(this.recording);
            void this.recording.restartStream().catch(() => {});
        }
        const sender = this.recording;
        for (let i = 0; i < samples.length; i += 16000) {
            sender.enqueueSegment(int16ToBase64(samples.subarray(i, i + 16000)));
        }
        if (!final) return;
        this.recording = undefined;
        this.capturing = false;
        this.turns.push({ sender, echo: this.echo });
        if (!this.finishing) this.set('transcribing');
        if (this.pending === 1) void this.transcribe();
        if (this.pending >= 4) this.finish();
    }

    private async transcribe() {
        const epoch = this.generation;
        const valid = () => epoch === this.generation && !this.ended && this.current();
        while (valid() && this.pending) {
            const { sender, echo } = this.turns[0];
            try {
                const { text } = await sender.finish(sender.getFinalSeq());
                if (!valid()) return;
                if (this.finishing && !text.trim()) throw new Error('Empty voice transcript');
                if (!resemblesPlayback(text, echo)) {
                    if (this.finishing) {
                        if (!this.saveDraft) throw new Error('Voice draft unavailable');
                        this.saveDraft(text.trim());
                    } else await this.send(text.trim(), valid);
                } else if (!this.capturing && this.pending === 1) this.interrupted = false;
            } catch {
                if (!valid()) return;
                sender.cancel();
                this.finish();
                this.set('draftFailed');
                return;
            }
            if (!valid()) return;
            sender.clearAll();
            this.senders.delete(sender);
            this.turns.shift();
        }
        if (!valid()) return;
        if (this.finishing && !this.worker) this.end();
        else if (!this.capturing && this.phase === 'transcribing') this.set(this.busy || this.prompt ? 'working' : 'listening');
    }

    private async send(text: string, valid: () => boolean) {
        const { sessionId, directory } = this.target;
        const ui = useSessionUIStore.getState();
        if (!sessionId && !this.sameDraft(ui.newSessionDraft)) return this.end();
        if (!sessionId || sessionId === ui.currentSessionId) this.selection = voiceSelection(sessionId);
        const { provider, model, agent, variant } = this.selection;
        if (!provider || !model) throw new Error('No model');
        await ui.sendMessage(text, provider, model, agent || undefined, undefined, undefined,
            [{ synthetic: true, text: instruction }], variant, 'normal', {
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
                    messageMinted: id => {
                        if (valid() && !this.capturing && this.pending === 1) {
                            this.prompt = id;
                            this.interrupted = false;
                        }
                    },
                },
            });
    }

    interrupt() {
        this.replyGeneration++;
        this.readings.length = 0;
        this.reading = undefined;
        this.audio?.interrupt();
        this.echoUntil = performance.now() + 550;
    }

    activity(busy: boolean, blocked: boolean) {
        this.busy = busy;
        this.blocked = blocked;
        if (blocked && this.worker) this.pause();
        else if (this.phase === 'working' || this.phase === 'listening') this.set(busy ? 'working' : 'listening');
    }

    request(key: string | undefined, play: (key: string) => void) {
        if (this.ended || this.requestKey === key) return;
        const announce = Boolean(this.worker || this.announcing);
        if (this.requestKey) stopReadingUnderKey(this.requestKey);
        if (key && this.worker) this.pause();
        this.requestKey = key;
        this.announcing = Boolean(key && announce);
        if (key && announce) play(key);
    }

    prepare(id: string, text: string) {
        if (this.prompt && !this.capturing) this.audio?.prepare(id, text);
    }

    observe(history: LatestReplyRecord[], chat: boolean, published?: VoicePublications) {
        const { changed, updates } = this.speech.observe(history, chat, this.prompt, published);
        if (changed) this.vocabulary = '';
        if (changed && chat) {
            const visible = visibleSpeech(history);
            const remaining = this.readings.filter(visible);
            this.readings.length = 0;
            if (this.reading && !visible(this.reading)) {
                this.interrupt();
                this.set(this.busy ? 'working' : 'listening');
            }
            this.readings.push(...remaining);
        }
        for (const update of updates) this.say(update);
        this.nextReading();
    }

    stream(record: LatestReplyRecord, parts: Part[]) {
        for (const update of this.speech.stream(record, parts)) this.say(update);
    }

    say(update: SpokenUpdate) {
        if (!this.audio || this.interrupted || this.capturing || this.pending > 1) return;
        if (update.final) this.prompt = undefined;
        if (this.readings.length >= 32) this.readings.shift();
        this.readings.push(update);
        this.nextReading();
    }

    private nextReading() {
        if (!this.audio || this.reading || !this.readings.length) return;
        const item = this.readings.shift()!;
        this.reading = item;
        const version = this.replyGeneration;
        const current = () => version === this.replyGeneration && this.reading === item;
        const audio = this.audio;
        void claimReplyForAutoRead(item.key).catch(() => true).then(async claimed => {
            if (!claimed || !current()) return;
            const text = await spokenText(item);
            if (!current()) return;
            return audio.speak(item.message, text, sentence => {
                if (!current()) return;
                this.lastSpoken = sentence;
                this.vocabulary = conversationVocabulary(sentence);
                this.set('reading');
            });
        }).then(() => {
            if (!current()) return;
            this.reading = undefined;
            this.echoUntil = performance.now() + 550;
            if (this.readings.length) this.nextReading();
            else this.set(this.busy ? 'working' : 'listening');
        }).catch(() => { if (current()) this.pause(true); });
    }
}
