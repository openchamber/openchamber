import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useConfigStore } from '@/stores/useConfigStore';

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Icon } from "@/components/icon/Icon";
import {
    SettingsCheckboxRow,
    SettingsFieldRow,
    SettingsStackedField,
    SettingsChipGroup,
    SETTINGS_SELECT_ROW_TRIGGER_CLASS,
    SETTINGS_HELPER_CLASS,
    SETTINGS_ICON_BUTTON_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { browserVoiceService } from '@/lib/voice/browserVoiceService';
import { VOICE_PROVIDER_LABEL_KEYS } from '@/lib/voice/providerLabel';
import { useDeviceInfo } from '@/lib/device';
import { startFocusedReading } from '@/lib/voice/readingAudioFocus';
import { cn } from '@/lib/utils';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useI18n } from '@/lib/i18n';
import { useCustomServerAddress } from '@/hooks/useCustomServerAddress';
import { localSpeechControls, useLocalTTS } from '@/hooks/useLocalTTS';
import { disposePreviewAudio } from './voicePreviewAudio';
import { TranscriptionPromptField } from './TranscriptionPromptField';
import { TranscriptCorrectionRow } from './TranscriptCorrectionRow';
import { CompatibleVoiceField, VOICE_TEXT_INPUT_CLASS } from './CompatibleVoiceField';
import { CompatibleKeyProviderField, SttKeyProviderField } from './KeyProviderField';
import { VoiceApiKeyField } from './VoiceApiKeyField';
import { LocalSttFields } from './LocalSttFields';
import { useLocalSttModels } from '@/hooks/useLocalSttModels';
import { OpenCodeModelField, OpenCodeVoiceField } from './OpenCodeVoiceFields';
import { useOpenCodeVoiceModels } from '@/hooks/useOpenCodeVoiceModels';
import { z } from 'zod';
import { installedVoiceOptions, holosPreview, previews, type LocalSpeechModel, type VoiceOption } from './installedVoiceOptions';
import { LongVoicePicker } from './LongVoicePicker';

import { useVoiceTab } from './voiceSettingsTabs';
import { VoiceModelList } from './VoiceModelList';
import { VoiceCard, VoiceToggle, SpeechControl } from './VoiceControls';
import { Switch } from '@/components/ui/switch';
import { LanguageVoices } from './LanguageVoices';

const LOCAL_TTS_MODEL_ID = 'kokoro-v1_0';
const buildLocalTtsVoiceOptions = (models: LocalSpeechModel[], locale: string): VoiceOption[] => {
    const options: VoiceOption[] = [];
    for (const model of models) {
        if (model.id !== LOCAL_TTS_MODEL_ID && !model.installed) continue;
        options.push(...installedVoiceOptions(model, locale));
    }
    return options;
};

const OPENAI_VOICE_OPTIONS = [
    { value: 'alloy', label: 'Alloy' },
    { value: 'ash', label: 'Ash' },
    { value: 'ballad', label: 'Ballad' },
    { value: 'coral', label: 'Coral' },
    { value: 'echo', label: 'Echo' },
    { value: 'fable', label: 'Fable' },
    { value: 'nova', label: 'Nova' },
    { value: 'onyx', label: 'Onyx' },
    { value: 'sage', label: 'Sage' },
    { value: 'shimmer', label: 'Shimmer' },
    { value: 'verse', label: 'Verse' },
    { value: 'marin', label: 'Marin' },
    { value: 'cedar', label: 'Cedar' },
];

export const VoiceSettings: React.FC = () => {
    const { isMobile } = useDeviceInfo();
    const { t, locale } = useI18n();
    const voiceProvider = useConfigStore((state) => state.voiceProvider);
    const setVoiceProvider = useConfigStore((state) => state.setVoiceProvider);
    const speechRate = useConfigStore((state) => state.speechRate);
    const setSpeechRate = useConfigStore((state) => state.setSpeechRate);
    const speechPitch = useConfigStore((state) => state.speechPitch);
    const setSpeechPitch = useConfigStore((state) => state.setSpeechPitch);
    const speechVolume = useConfigStore((state) => state.speechVolume);
    const setSpeechVolume = useConfigStore((state) => state.setSpeechVolume);
    const sayVoice = useConfigStore((state) => state.sayVoice);
    const setSayVoice = useConfigStore((state) => state.setSayVoice);
    const localTtsVoiceId = useConfigStore((state) => state.localTtsVoiceId);
    const localTtsModelId = useConfigStore((state) => state.localTtsModelId);
    const setLocalTtsModelId = useConfigStore((state) => state.setLocalTtsModelId);
    const tab = useVoiceTab(state => state.tab);
    const setTab = useVoiceTab(state => state.setTab);
    const savedModel = useConfigStore(state => state.sttLocalModel);
    const localTtsModels = useLocalSttModels(savedModel);
    const localTtsVoiceOptions = useMemo(() => buildLocalTtsVoiceOptions(localTtsModels.models, locale), [localTtsModels.models, locale]);
    const selectedVoice = localTtsVoiceOptions.find(v => v.modelId === localTtsModelId && v.speakerId === localTtsVoiceId);
    const ttsFollowTextLanguage = useConfigStore((state) => state.ttsFollowTextLanguage);
    const setTtsFollowTextLanguage = useConfigStore((state) => state.setTtsFollowTextLanguage);
    const setLocalTtsVoiceId = useConfigStore((state) => state.setLocalTtsVoiceId);
    const { speak: speakLocalTts, stop: stopLocalTts, unlockAudio: unlockLocalAudio, isPlaying: isLocalTtsPlaying, error: localTtsError } = useLocalTTS();
    const previewRef = useRef<ReturnType<typeof startFocusedReading> | null>(null);
    const beginPreview = useCallback((stopPlayback: () => void) => {
        const preview = startFocusedReading('voice-settings-preview', () => {
            stopPlayback();
            if (previewRef.current === preview) previewRef.current = null;
        });
        previewRef.current = preview;
        return preview;
    }, []);
    useEffect(() => () => previewRef.current?.stop(), []);

    const [previewLanguage, setPreviewLanguage] = useState('');
    const previewLocalVoice = useCallback((option = selectedVoice, language = '') => {
        if (isLocalTtsPlaying && previewLanguage === language) return previewRef.current?.stop();
        const preview = beginPreview(stopLocalTts);
        setPreviewLanguage(language);
        const model = option?.modelId ?? localTtsModelId;
        const speakerId = option?.speakerId ?? localTtsVoiceId;
        const voiceName = option?.label.split(' · ')[0] ?? String(speakerId);
        const sample = model === 'holos-uk-v1'
            ? holosPreview(speakerId)
            : previews.get(language) ?? option?.sample ?? t('settings.voice.page.preview.voiceLine', { voiceName });
        unlockLocalAudio();
        void speakLocalTts(sample, {
            model, speakerId,
            ...localSpeechControls(useConfigStore.getState()),
            beforePlayback: preview.beforePlayback,
            onEnd: preview.finish,
            onError: preview.finish,
        });
    }, [isLocalTtsPlaying, previewLanguage, localTtsModelId, localTtsVoiceId, selectedVoice, speakLocalTts, stopLocalTts, unlockLocalAudio, beginPreview, t]);
    const browserVoice = useConfigStore((state) => state.browserVoice);
    const setBrowserVoice = useConfigStore((state) => state.setBrowserVoice);
    const opencodeTtsModel = useConfigStore((state) => state.opencodeTtsModel);
    const opencodeTtsVoice = useConfigStore((state) => state.opencodeTtsVoice);
    const setOpencodeTtsModel = useConfigStore((state) => state.setOpencodeTtsModel);
    const openaiVoice = useConfigStore((state) => state.openaiVoice);
    const setOpenaiVoice = useConfigStore((state) => state.setOpenaiVoice);
    const hasOpenaiApiKey = useConfigStore((state) => state.voiceApiKeys.openai);
    const refreshVoiceApiKeys = useConfigStore((state) => state.refreshVoiceApiKeys);
    const openaiCompatibleUrl = useConfigStore((state) => state.openaiCompatibleUrl);
    const setOpenaiCompatibleUrl = useConfigStore((state) => state.setOpenaiCompatibleUrl);
    const openaiCompatibleVoice = useConfigStore((state) => state.openaiCompatibleVoice);
    const openaiCompatibleTtsModel = useConfigStore((state) => state.openaiCompatibleTtsModel);
    const setOpenaiCompatibleTtsModel = useConfigStore((state) => state.setOpenaiCompatibleTtsModel);
    const openaiCompatibleTtsEndpointPath = useConfigStore((state) => state.openaiCompatibleTtsEndpointPath);
    const openaiCompatibleKeyProvider = useConfigStore((state) => state.openaiCompatibleKeyProvider);
    const setOpenaiCompatibleTtsEndpointPath = useConfigStore((state) => state.setOpenaiCompatibleTtsEndpointPath);
    const showMessageTTSButtons = useConfigStore((state) => state.showMessageTTSButtons);
    const autoReadAloudEnabled = useConfigStore((state) => state.autoReadAloudEnabled);
    const ttsInputMode = useConfigStore((state) => state.ttsInputMode);
    const setTtsInputMode = useConfigStore((state) => state.setTtsInputMode);
    const ttsChunkedMode = useConfigStore((state) => state.ttsChunkedMode);
    const setTtsChunkedMode = useConfigStore((state) => state.setTtsChunkedMode);
    const sttProvider = useConfigStore((state) => state.sttProvider);
    const setSttProvider = useConfigStore((state) => state.setSttProvider);
    const sttServerUrl = useConfigStore((state) => state.sttServerUrl);
    const setSttServerUrl = useConfigStore((state) => state.setSttServerUrl);
    const sttModel = useConfigStore((state) => state.sttModel);
    const setSttModel = useConfigStore((state) => state.setSttModel);
    const sttEndpointPath = useConfigStore((state) => state.sttEndpointPath);
    const setSttEndpointPath = useConfigStore((state) => state.setSttEndpointPath);
    const sttOpencodeModel = useConfigStore((state) => state.sttOpencodeModel);
    const setSttOpencodeModel = useConfigStore((state) => state.setSttOpencodeModel);
    const sttLanguage = useConfigStore((state) => state.sttLanguage);
    const setSttLanguage = useConfigStore((state) => state.setSttLanguage);
    const setShowMessageTTSButtons = useConfigStore((state) => state.setShowMessageTTSButtons);
    const setAutoReadAloudEnabled = useConfigStore((state) => state.setAutoReadAloudEnabled);
    const dictationEnabled = useConfigStore((state) => state.dictationEnabled);
    const setDictationEnabled = useConfigStore((state) => state.setDictationEnabled);
    const dictationAutoSend = useConfigStore((state) => state.dictationAutoSend);
    const setDictationAutoSend = useConfigStore((state) => state.setDictationAutoSend);

    const [isSayAvailable, setIsSayAvailable] = useState(false);
    const [sayVoices, setSayVoices] = useState<Array<{ name: string; locale: string }>>([]);
    const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

    const [isOpenAIAvailable, setIsOpenAIAvailable] = useState(false);
    const [voiceEnterpriseMode, setVoiceEnterpriseMode] = useState(false);
    const [isOpenAIPreviewPlaying, setIsOpenAIPreviewPlaying] = useState(false);

    const [isCompatiblePreviewPlaying, setIsCompatiblePreviewPlaying] = useState(false);
    const { committedUrl: committedCompatibleUrl, commitUrl: setCommittedCompatibleUrl, keyRevision: compatibleKeyRevision, keyServer, reloadVoices, approveAddress } = useCustomServerAddress(openaiCompatibleUrl);
    const sttUrlInputRef = useRef<HTMLInputElement>(null);
    const { committedUrl: committedSttUrl, commitUrl: setCommittedSttUrl } = useCustomServerAddress(sttServerUrl, sttUrlInputRef);

    const { catalog: openCodeModels, reload: reloadOpenCodeModels } = useOpenCodeVoiceModels();
    const [isOpenCodePreviewPlaying, setIsOpenCodePreviewPlaying] = useState(false);
    const [openCodePreviewError, setOpenCodePreviewError] = useState<string | null>(null);

    const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [isBrowserPreviewPlaying, setIsBrowserPreviewPlaying] = useState(false);

    useEffect(() => {
        const loadVoices = async () => {
            const voices = await browserVoiceService.waitForVoices();
            setBrowserVoices(voices);
        };
        loadVoices();

        if ('speechSynthesis' in window) {
            window.speechSynthesis.onvoiceschanged = () => {
                setBrowserVoices(window.speechSynthesis.getVoices());
            };
        }

        return () => {
            if ('speechSynthesis' in window) {
                window.speechSynthesis.onvoiceschanged = null;
            }
        };
    }, []);

    const filteredBrowserVoices = useMemo(() => {
        return browserVoices
            .filter(v => v.lang)
            .sort((a, b) => {
                const aIsEnglish = a.lang.startsWith('en');
                const bIsEnglish = b.lang.startsWith('en');
                if (aIsEnglish && !bIsEnglish) return -1;
                if (!aIsEnglish && bIsEnglish) return 1;
                const langCompare = a.lang.localeCompare(b.lang);
                if (langCompare !== 0) return langCompare;
                return a.name.localeCompare(b.name);
            });
    }, [browserVoices]);

    const previewBrowserVoice = useCallback(async () => {
        if (isBrowserPreviewPlaying) {
            previewRef.current?.stop();
            return;
        }

        const selectedVoice = browserVoices.find(v => v.name === browserVoice);
        const voiceName = selectedVoice?.name ?? t('settings.voice.page.preview.browserVoiceFallback');
        const previewText = t('settings.voice.page.preview.voiceLine', { voiceName });

        const preview = beginPreview(() => {
            browserVoiceService.cancelSpeech();
            setIsBrowserPreviewPlaying(false);
        });
        const finish = () => {
            preview.finish();
            if (previewRef.current === preview) setIsBrowserPreviewPlaying(false);
        };
        setIsBrowserPreviewPlaying(true);
        try {
            await browserVoiceService.speakText(previewText, selectedVoice?.lang ?? navigator.language, finish, {
                rate: speechRate,
                pitch: speechPitch,
                volume: speechVolume,
                voiceName: browserVoice || undefined,
                beforePlayback: preview.beforePlayback,
                onError: finish,
            });
        } catch {
            finish();
        }
    }, [browserVoice, browserVoices, speechRate, speechPitch, speechVolume, isBrowserPreviewPlaying, beginPreview, t]);

    useEffect(() => {
        void refreshVoiceApiKeys({ force: true });
    }, [refreshVoiceApiKeys]);

    useEffect(() => {
        if ((voiceProvider !== 'openai' && voiceProvider !== 'openai-compatible')) {
            setIsOpenAIAvailable(hasOpenaiApiKey);
            return;
        }

        const checkOpenAIAvailability = async () => {
            try {
                const response = await runtimeFetch('/api/tts/status');
                const data = await response.json();
                const hasServerKey = data.available;
                const hasSettingsKey = hasOpenaiApiKey;
                const enterpriseMode = data.enterpriseMode === true;
                setVoiceEnterpriseMode(enterpriseMode);
                setIsOpenAIAvailable(!enterpriseMode && (hasServerKey || hasSettingsKey));
            } catch {
                setIsOpenAIAvailable(hasOpenaiApiKey);
            }
        };

        checkOpenAIAvailability();
    }, [hasOpenaiApiKey, voiceProvider]);

    useEffect(() => {
        runtimeFetch('/api/tts/say/status')
            .then(res => res.json())
            .then(data => {
                setIsSayAvailable(data.available);
                if (data.voices) {
                    const uniqueVoices = data.voices
                        .filter((v: { name: string; locale: string }, i: number, arr: Array<{ name: string; locale: string }>) =>
                            arr.findIndex((x: { name: string }) => x.name === v.name) === i
                        )
                        .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
                    setSayVoices(uniqueVoices);
                }
            })
            .catch(() => {
                setIsSayAvailable(false);
            });
    }, []);

    const playAudioPreview = useCallback(async (
        path: string,
        body: Record<string, unknown>,
        setPlaying: (playing: boolean) => void,
        onFailed?: (message: string) => void,
        playbackRate = 1,
    ) => {
        let audio: HTMLAudioElement | null = null;
        let started = false;
        const controller = new AbortController();
        const preview = beginPreview(() => {
            controller.abort();
            disposePreviewAudio(audio);
            setPlaying(false);
        });
        const finish = () => {
            preview.finish();
            disposePreviewAudio(audio);
            if (previewRef.current === preview) setPlaying(false);
        };
        setPlaying(true);
        try {
            const response = await runtimeFetch(path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            if (!response.ok) {
                const { data } = z.object({ error: z.string(), reasonCode: z.string().optional() }).safeParse(await response.json().catch(() => null));
                throw new Error(data?.reasonCode === 'provider_response_unreadable' ? t('settings.voice.opencode.unreadableResponse', { model: String(body.model) }) : data?.error ?? 'Preview failed');
            }
            const blob = await response.blob();
            if (controller.signal.aborted) return;
            const player = new Audio(URL.createObjectURL(blob));
            player.playbackRate = playbackRate;
            audio = player;
            player.onended = finish;
            player.onerror = finish;
            let interruption = 0;
            const play = async () => {
                const attempt = interruption;
                try {
                    await player.play();
                } catch (error) {
                    // external: https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play#exceptions Pausing rejects pending play; a later gain can already be resuming the same player.
                    if (error instanceof Error && error.name === 'AbortError' && attempt !== interruption) return;
                    throw error;
                }
            };
            await preview.beforePlayback({
                pause: () => { interruption += 1; player.pause(); },
                resume: async () => { if (started) await play(); },
            });
            started = true;
            await play();
        } catch (error) {
            const current = previewRef.current === preview;
            finish();
            if (current) onFailed?.(error instanceof Error ? error.message : String(error));
        }
    }, [beginPreview, t]);

    const previewVoice = useCallback((voice = sayVoice, language = '') => {
        if (isPreviewPlaying && previewLanguage === language) {
            previewRef.current?.stop();
            return;
        }
        setPreviewLanguage(language);
        void playAudioPreview('/api/tts/say/speak', {
            text: previews.get(language) ?? t('settings.voice.page.preview.voiceLine', { voiceName: voice }),
            voice,
            rate: Math.round(100 + (speechRate - 0.5) * 200),
        }, setIsPreviewPlaying);
    }, [isPreviewPlaying, previewLanguage, playAudioPreview, sayVoice, speechRate, t]);

    const previewOpenAIVoice = useCallback(() => {
        if (isOpenAIPreviewPlaying) {
            previewRef.current?.stop();
            return;
        }
        void playAudioPreview('/api/tts/speak', {
            text: t('settings.voice.page.preview.voiceLine', { voiceName: openaiVoice }),
            voice: openaiVoice,
            speed: speechRate,
        }, setIsOpenAIPreviewPlaying);
    }, [isOpenAIPreviewPlaying, playAudioPreview, openaiVoice, speechRate, t]);

    const previewCompatibleVoice = useCallback(() => {
        if (isCompatiblePreviewPlaying) {
            previewRef.current?.stop();
            return;
        }
        if (!openaiCompatibleUrl.trim()) return;
        approveAddress();
        void playAudioPreview('/api/tts/speak', {
            text: t('settings.voice.page.preview.customServerLine'),
            voice: openaiCompatibleVoice,
            model: openaiCompatibleTtsModel || undefined,
            speed: speechRate,
            baseURL: openaiCompatibleUrl,
            endpointPath: openaiCompatibleTtsEndpointPath || undefined,
            keyProvider: openaiCompatibleKeyProvider,
        }, setIsCompatiblePreviewPlaying);
    }, [isCompatiblePreviewPlaying, playAudioPreview, openaiCompatibleUrl, openaiCompatibleVoice, openaiCompatibleTtsModel, openaiCompatibleTtsEndpointPath, openaiCompatibleKeyProvider, approveAddress, speechRate, t]);

    const previewIcon = (playing: boolean) => (playing ? <Icon name="stop" className="w-3.5 h-3.5" /> : <Icon name="play" className="w-3.5 h-3.5" />);

    const previewOpenCodeVoice = () => {
        if (isOpenCodePreviewPlaying) {
            previewRef.current?.stop();
            return;
        }
        setOpenCodePreviewError(null);
        void playAudioPreview('/api/voice/opencode/speech', {
            text: t('settings.voice.opencode.previewLine'),
            model: opencodeTtsModel,
            voice: opencodeTtsVoice || undefined,
        }, setIsOpenCodePreviewPlaying, setOpenCodePreviewError, speechRate);
    };

    const sttLanguageField = (
        <SettingsStackedField
            label={t('settings.voice.page.field.language')}
            info={t('settings.voice.page.field.sttLanguageHint')}
            controlClassName="max-w-[8rem]"
        >
            <input
                type="text"
                value={sttLanguage}
                onChange={(e) => setSttLanguage(e.target.value)}
                placeholder="auto"
                className={VOICE_TEXT_INPUT_CLASS}
            />
        </SettingsStackedField>
    );
    const openCodeHidden = openCodeModels.status === 'unsupported' || openCodeModels.status === 'loading';

    const inputProvider = sttProvider === 'openai-compatible' ? t('settings.voice.page.provider.server')
        : sttProvider === 'opencode' ? t('settings.voice.page.provider.opencode') : t('settings.voice.page.provider.local');
    const outputProvider = t(VOICE_PROVIDER_LABEL_KEYS[voiceProvider]);
    const voiceField = (
        <>
            {voiceProvider === 'openai-compatible' && (
                <CompatibleVoiceField committedUrl={committedCompatibleUrl} keyRevision={compatibleKeyRevision}>
                    <Button size="sm" variant="ghost" className={SETTINGS_ICON_BUTTON_CLASS} onClick={previewCompatibleVoice} title={t('settings.voice.page.actions.preview')} aria-label={t('settings.voice.page.actions.preview')} disabled={!openaiCompatibleUrl.trim()}>
                        {previewIcon(isCompatiblePreviewPlaying)}
                    </Button>
                </CompatibleVoiceField>
            )}
            {voiceProvider === 'opencode' && (
                <OpenCodeVoiceField catalog={openCodeModels} error={openCodePreviewError}>
                    <Button size="sm" variant="ghost" className={SETTINGS_ICON_BUTTON_CLASS} onClick={previewOpenCodeVoice} title={t('settings.voice.page.actions.preview')} aria-label={t('settings.voice.page.actions.preview')} disabled={openCodeModels.status !== 'ready' || !openCodeModels.speech.some((model) => model.id === opencodeTtsModel)}>
                        {previewIcon(isOpenCodePreviewPlaying)}
                    </Button>
                </OpenCodeVoiceField>
            )}
            {voiceProvider === 'openai-compatible' || voiceProvider === 'opencode' ? null : (
                <div className="flex min-w-0 items-center gap-1.5 [&>button:first-child]:h-7 [&>button:first-child]:min-w-0 [&>button:last-child]:size-7 [&>button:last-child]:shrink-0 [&>button:last-child]:text-[var(--primary-text)]">
                    {voiceProvider === 'local' && (
                        <>
                            <LongVoicePicker
                                voices={localTtsVoiceOptions.map(v => v.label)}
                                triggerLabel={selectedVoice?.label.split(' · ').slice(0, 2).join(' · ')}
                                value={selectedVoice?.label ?? t('settings.voice.page.field.selectVoicePlaceholder')}
                                onPick={(value) => {
                                    const option = localTtsVoiceOptions.find(v => v.label === value);
                                    if (!option) return;
                                    setLocalTtsModelId(option.modelId);
                                    setLocalTtsVoiceId(option.speakerId);
                                }}
                            />
                            <Button size="sm" variant="ghost" className={SETTINGS_ICON_BUTTON_CLASS} onClick={() => previewLocalVoice()} title={t('settings.voice.page.actions.preview')} aria-label={t('settings.voice.page.actions.preview')}>
                                {previewIcon(isLocalTtsPlaying && !previewLanguage)}
                            </Button>
                        </>
                    )}

                    {voiceProvider === 'openai' && isOpenAIAvailable && (
                        <>
                            <Select value={openaiVoice} onValueChange={setOpenaiVoice}>
                                <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS}>
                                    <SelectValue placeholder={t('settings.voice.page.field.selectVoicePlaceholder')}>
                                        {(value) => OPENAI_VOICE_OPTIONS.find((v) => v.value === value)?.label ?? value}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {OPENAI_VOICE_OPTIONS.map((v) => (
                                        <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Button size="sm" variant="ghost" className={SETTINGS_ICON_BUTTON_CLASS} onClick={previewOpenAIVoice} title={t('settings.voice.page.actions.preview')} aria-label={t('settings.voice.page.actions.preview')}>
                                {previewIcon(isOpenAIPreviewPlaying)}
                            </Button>
                        </>
                    )}

                    {voiceProvider === 'say' && isSayAvailable && sayVoices.length > 0 && (
                        <>
                            <Select value={sayVoice} onValueChange={setSayVoice}>
                                <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS}>
                                    <SelectValue placeholder={t('settings.voice.page.field.selectVoicePlaceholder')} />
                                </SelectTrigger>
                                <SelectContent>
                                    {sayVoices.map((v) => (
                                        <SelectItem key={v.name} value={v.name}>{v.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Button size="sm" variant="ghost" className={SETTINGS_ICON_BUTTON_CLASS} onClick={() => previewVoice()} title={t('settings.voice.page.actions.preview')} aria-label={t('settings.voice.page.actions.preview')}>
                                {previewIcon(isPreviewPlaying && !previewLanguage)}
                            </Button>
                        </>
                    )}

                    {voiceProvider === 'browser' && (
                        <>
                            <Select value={browserVoice || '$auto'} onValueChange={(value) => setBrowserVoice(value === '$auto' ? '' : value)}>
                                <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS}>
                                    <SelectValue placeholder={t('settings.voice.page.field.auto')}>
                                        {(value) => (value === '$auto' ? t('settings.voice.page.field.auto') : value)}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="$auto">{t('settings.voice.page.field.auto')}</SelectItem>
                                    {filteredBrowserVoices.map((v) => (
                                        <SelectItem key={v.name} value={v.name}>{v.name} ({v.lang})</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Button size="sm" variant="ghost" className={SETTINGS_ICON_BUTTON_CLASS} onClick={previewBrowserVoice} title={t('settings.voice.page.actions.preview')} aria-label={t('settings.voice.page.actions.preview')}>
                                {previewIcon(isBrowserPreviewPlaying)}
                            </Button>
                        </>
                    )}
                </div>
            )}
        </>
    );
    const localPreviewError = voiceProvider === 'local' && localTtsError && <p className="typography-meta text-[var(--status-error)]">{localTtsError}</p>;
    const heading = tab === 'recognition' ? t('settings.voice.page.section.speechRecognition') : t('settings.voice.page.assistant');
    return (
        <div className="@container">
            {tab === 'voice' ? (
                <div className="space-y-6">
                    <header className="space-y-1.5" data-settings-item="voice.conversation">
                        {!isMobile && <h2 className="typography-settings-section-title">{t('settings.page.voice.title')}</h2>}
                        <p className="typography-settings-description text-muted-foreground">{t('settings.voice.page.conversationHint', { mode: t('voice.chat.mode') })}</p>
                    </header>
                    <div className="grid min-w-0 gap-3 @2xl:grid-cols-2">
                        <VoiceCard icon="mic" settingsItem="voice.input" provider={inputProvider} open={() => setTab('recognition')}
                            title={t('settings.openchamber.keyboardShortcuts.action.toggle_dictation.label')}
                            action={<Switch size="sm" checked={dictationEnabled} onCheckedChange={setDictationEnabled}
                                aria-label={t('settings.voice.page.field.enableVoiceInputAria')} />}>
                            {sttProvider === 'local' ? <LocalSttFields catalog={localTtsModels} compact /> : (
                                <Button variant="outline" size="sm" className="h-7 w-fit max-w-full justify-between" onClick={() => setTab('recognition')}>
                                    <span className="truncate">{(sttProvider === 'opencode' ? sttOpencodeModel : sttModel) || inputProvider}</span>
                                    <Icon name="arrow-right-s" className="size-4 rtl:rotate-180" />
                                </Button>
                            )}
                            <div>
                                <VoiceToggle checked={dictationAutoSend} onChange={setDictationAutoSend}
                                    label={t('settings.voice.page.field.dictationAutoSend')} info={t('settings.voice.page.field.dictationAutoSendInfo')}
                                    settingsItem="voice.dictation-auto-send" />
                                <TranscriptCorrectionRow />
                            </div>
                        </VoiceCard>
                        <VoiceCard icon="volume-up" settingsItem="voice.preferences" title={t('settings.voice.page.assistant')}
                            provider={outputProvider} open={() => setTab('speech')}>
                            {voiceField}
                            {localPreviewError}
                            <div className="grid grid-cols-[minmax(0,max-content)_minmax(3rem,1fr)_3rem]">
                                <SpeechControl label={t('settings.voice.page.field.speechRate')} value={speechRate} setValue={setSpeechRate} suffix="×" />
                                <SpeechControl label={t('settings.voice.page.field.speechPitch')} value={speechPitch} setValue={setSpeechPitch} />
                                <SpeechControl label={t('settings.voice.page.field.speechVolume')} value={speechVolume} setValue={setSpeechVolume} volume />
                            </div>
                        </VoiceCard>
                    </div>
                    {(voiceProvider === 'local' || voiceProvider === 'say') && (
                        <section className="space-y-2" data-settings-item="voice.languages">
                            <h2 className="typography-settings-group-title">{t('settings.voice.page.byLanguage')}</h2>
                            <VoiceToggle checked={ttsFollowTextLanguage} onChange={setTtsFollowTextLanguage}
                                label={t('settings.voice.page.field.followTextLanguage')} info={t('settings.voice.page.field.followTextLanguageInfo')} />
                            {ttsFollowTextLanguage && <LanguageVoices key={voiceProvider} provider={voiceProvider}
                                models={localTtsModels.models} voices={localTtsVoiceOptions} playing={isLocalTtsPlaying || isPreviewPlaying ? previewLanguage : null}
                                sayVoices={sayVoices} previewLocal={previewLocalVoice} previewSay={previewVoice} />}
                        </section>
                    )}
                    <section data-settings-item="voice.playback">
                        <h2 className="typography-settings-group-title mb-2">{t('settings.voice.page.messages')}</h2>
                        <VoiceToggle checked={showMessageTTSButtons} onChange={setShowMessageTTSButtons} label={t('settings.voice.page.showButton')} />
                        <VoiceToggle checked={autoReadAloudEnabled} onChange={setAutoReadAloudEnabled}
                            label={t('settings.voice.page.field.autoReadAloud')} info={t('settings.voice.page.tooltip.autoReadAloud')}
                            settingsItem="voice.auto-read-aloud" />
                    </section>
                </div>
            ) : !isMobile && (
                <div className="mb-6 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setTab('voice')} className="typography-ui-label flex items-center gap-1 text-muted-foreground hover:text-foreground">
                        <Icon name="arrow-left" className="size-4 rtl:rotate-180" />{t('settings.page.voice.title')}
                    </button>
                    <span className="text-muted-foreground">/</span>
                    <h2 className="typography-settings-section-title">{heading}</h2>
                </div>
            )}
            {tab === 'recognition' && (
                <div data-settings-item="voice.speech-recognition" className="space-y-5">
                    <SettingsFieldRow
                        label={t('settings.voice.page.field.provider')}
                        info={(
                            <ul className="space-y-1">
                                <li><strong>{t('settings.voice.page.provider.local')}</strong> {t('settings.voice.page.tooltip.sttLocal')}</li>
                                <li><strong>{t('settings.voice.page.provider.server')}</strong> {t('settings.voice.page.tooltip.sttServer')}</li>
                                <li><strong>{t('settings.voice.page.provider.opencode')}</strong> {t('settings.voice.opencode.sttTooltip')}</li>
                            </ul>
                        )}
                    >
                        <SettingsChipGroup
                            value={sttProvider}
                            onChange={setSttProvider}
                            aria-label={t('settings.voice.page.field.provider')}
                            options={[
                                { value: 'local', label: t('settings.voice.page.provider.local') },
                                { value: 'openai-compatible', label: t('settings.voice.page.provider.server') },
                                ...(openCodeHidden && sttProvider !== 'opencode'
                                    ? []
                                    : [{ value: 'opencode' as const, label: t('settings.voice.page.provider.opencode') }]),
                            ]}
                        />
                    </SettingsFieldRow>

                    {sttProvider === 'local' && <LocalSttFields catalog={localTtsModels} languageField={sttLanguageField} />}

                    {sttProvider === 'opencode' && (
                        <div className="space-y-3">
                            <OpenCodeModelField
                                catalog={openCodeModels}
                                kind="transcription"
                                value={sttOpencodeModel}
                                onSelect={(model) => setSttOpencodeModel(model.id)}
                                onRetry={reloadOpenCodeModels}
                            />
                            {sttLanguageField}
                            <TranscriptionPromptField />
                        </div>
                    )}

                    {sttProvider === 'openai-compatible' && (
                        <div className="space-y-3">
                            <SettingsStackedField
                                label={(
                                    <span className={cn(!sttServerUrl.trim() && 'text-[var(--status-error)]')}>
                                        {t('settings.voice.page.field.serverUrl')}
                                    </span>
                                )}
                                info={t('settings.voice.page.field.sttServerUrlHint')}
                            >
                                <div className="relative w-full">
                                    <input
                                        ref={sttUrlInputRef}
                                        type="text"
                                        value={sttServerUrl}
                                        onChange={(e) => setSttServerUrl(e.target.value)}
                                        onBlur={(e) => { if (document.activeElement !== e.currentTarget) setCommittedSttUrl(sttServerUrl); }}
                                        onKeyDown={(e) => { if (e.key === 'Enter') setCommittedSttUrl(sttServerUrl); }}
                                        placeholder="http://localhost:8001/v1"
                                        className={VOICE_TEXT_INPUT_CLASS}
                                    />
                                    {sttServerUrl && (
                                        <button
                                            type="button"
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => { setSttServerUrl(''); setCommittedSttUrl(''); }}
                                            className="absolute inset-e-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                        >
                                            <Icon name="close" className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            </SettingsStackedField>
                            <SettingsStackedField
                                label={t('settings.voice.page.field.apiKey')}
                                description={t('settings.voice.page.field.apiKeyOptional')}
                            >
                                <VoiceApiKeyField kind="stt" />
                            </SettingsStackedField>
                            <SttKeyProviderField serverUrl={sttServerUrl} committedUrl={committedSttUrl} />
                            <SettingsStackedField label={t('settings.voice.page.field.model')}>
                                <input
                                    type="text"
                                    value={sttModel}
                                    onChange={(e) => setSttModel(e.target.value)}
                                    placeholder="deepdml/faster-whisper-large-v3-turbo-ct2"
                                    className={VOICE_TEXT_INPUT_CLASS}
                                />
                            </SettingsStackedField>
                            <SettingsStackedField
                                settingsItem="voice.stt-endpoint-path"
                                label={t('settings.voice.page.field.endpointPath')}
                                info={t('settings.voice.page.field.endpointPathHint')}
                            >
                                <input
                                    type="text"
                                    value={sttEndpointPath}
                                    aria-label={t('settings.voice.page.field.endpointPath')}
                                    dir="ltr"
                                    onChange={(e) => setSttEndpointPath(e.target.value)}
                                    placeholder="/audio/transcriptions"
                                    className={VOICE_TEXT_INPUT_CLASS}
                                />
                            </SettingsStackedField>
                            {sttLanguageField}
                            <TranscriptionPromptField />
                        </div>
                    )}

                </div>
            )}
            {tab === 'speech' && (
                <div data-settings-item="voice.tts-provider" className="space-y-5">
                    <SettingsFieldRow
                        label={t('settings.voice.page.field.provider')}
                        info={(
                            <ul className="space-y-1">
                                <li><strong>{t('settings.voice.page.provider.browser')}</strong> {t('settings.voice.page.tooltip.browser')}</li>
                                <li><strong>{t('settings.voice.page.provider.local')}</strong> {t('settings.voice.page.tooltip.localTts')}</li>
                                <li><strong>{t('settings.voice.page.provider.openai')}</strong> {t('settings.voice.page.tooltip.openai')}</li>
                                <li><strong>{t('settings.voice.page.provider.custom')}</strong> {t('settings.voice.page.tooltip.custom')}</li>
                                <li><strong>{t('settings.voice.page.provider.opencode')}</strong> {t('settings.voice.opencode.ttsTooltip')}</li>
                                <li><strong>{t('settings.voice.page.provider.say')}</strong> {t('settings.voice.page.tooltip.say')}</li>
                            </ul>
                        )}
                    >
                        <SettingsChipGroup
                            value={voiceProvider}
                            onChange={setVoiceProvider}
                            aria-label={t('settings.voice.page.field.provider')}
                            options={[
                                { value: 'browser', label: t('settings.voice.page.provider.browser') },
                                { value: 'local', label: t('settings.voice.page.provider.local') },
                                { value: 'openai', label: t('settings.voice.page.provider.openai') },
                                { value: 'openai-compatible', label: t('settings.voice.page.provider.custom') },
                                ...(openCodeHidden && voiceProvider !== 'opencode'
                                    ? []
                                    : [{ value: 'opencode' as const, label: t('settings.voice.page.provider.opencode') }]),
                                ...(isSayAvailable
                                    ? [{
                                        value: 'say' as const,
                                        label: (
                                            <>
                                                <Icon name="apple" className="me-0.5 h-3.5 w-3.5" />
                                                {t('settings.voice.page.provider.say')}
                                            </>
                                        ),
                                    }]
                                    : []),
                            ]}
                        />
                    </SettingsFieldRow>

                    {voiceEnterpriseMode && (voiceProvider === 'openai' || voiceProvider === 'openai-compatible') && (
                        <p className={SETTINGS_HELPER_CLASS}>{t('settings.voice.page.enterpriseMode')}</p>
                    )}

                    {voiceProvider === 'openai' && (
                        <SettingsStackedField
                            label={(
                                <span className={cn(!isOpenAIAvailable && 'text-[var(--status-error)]')}>
                                    {t('settings.voice.page.field.apiKey')}
                                </span>
                            )}
                            description={isOpenAIAvailable && !hasOpenaiApiKey
                                ? t('settings.voice.page.field.apiKeyHintUsingConfig')
                                : !isOpenAIAvailable
                                    ? t('settings.voice.page.field.apiKeyHintRequired')
                                    : t('settings.voice.page.field.apiKeyHintProvide')}
                        >
                            <VoiceApiKeyField kind="openai" />
                        </SettingsStackedField>
                    )}

                    {voiceProvider === 'openai-compatible' && (
                        <div className="space-y-3">
                            <SettingsStackedField
                                label={(
                                    <span className={cn(!openaiCompatibleUrl.trim() && 'text-[var(--status-error)]')}>
                                        {t('settings.voice.page.field.serverUrl')}
                                    </span>
                                )}
                                info={t('settings.voice.page.field.serverUrlHint')}
                            >
                                <div className="relative w-full">
                                    <input
                                        type="text"
                                        value={openaiCompatibleUrl}
                                        onChange={(e) => setOpenaiCompatibleUrl(e.target.value)}
                                        onBlur={(e) => { if (document.activeElement !== e.currentTarget) setCommittedCompatibleUrl(openaiCompatibleUrl); }}
                                        onKeyDown={(e) => { if (e.key === 'Enter') setCommittedCompatibleUrl(openaiCompatibleUrl); }}
                                        placeholder="http://localhost:8880/v1"
                                        className={VOICE_TEXT_INPUT_CLASS}
                                    />
                                    {openaiCompatibleUrl && (
                                        <button
                                            type="button"
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => { setOpenaiCompatibleUrl(''); setCommittedCompatibleUrl(''); }}
                                            className="absolute inset-e-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                        >
                                            <Icon name="close" className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            </SettingsStackedField>
                            <SettingsStackedField
                                label={t('settings.voice.page.field.apiKey')}
                                description={t('settings.voice.page.field.apiKeyOptional')}
                            >
                                <VoiceApiKeyField kind="openaiCompatible" speechServer={keyServer} onSaved={reloadVoices} />
                            </SettingsStackedField>
                            <CompatibleKeyProviderField serverUrl={openaiCompatibleUrl} committedUrl={committedCompatibleUrl} />
                            <SettingsStackedField label={t('settings.voice.page.field.model')}>
                                <input
                                    type="text"
                                    value={openaiCompatibleTtsModel}
                                    onChange={(e) => setOpenaiCompatibleTtsModel(e.target.value)}
                                    placeholder="speaches-ai/Kokoro-82M-v1.0-ONNX"
                                    className={VOICE_TEXT_INPUT_CLASS}
                                />
                            </SettingsStackedField>
                            <SettingsStackedField
                                settingsItem="voice.tts-endpoint-path"
                                label={t('settings.voice.page.field.endpointPath')}
                                info={t('settings.voice.page.field.endpointPathHint')}
                            >
                                <input
                                    type="text"
                                    value={openaiCompatibleTtsEndpointPath}
                                    aria-label={t('settings.voice.page.field.endpointPath')}
                                    dir="ltr"
                                    onChange={(e) => setOpenaiCompatibleTtsEndpointPath(e.target.value)}
                                    placeholder="/audio/speech"
                                    className={VOICE_TEXT_INPUT_CLASS}
                                />
                            </SettingsStackedField>
                    </div>
                    )}

                    {voiceProvider === 'opencode' && (
                        <div className="space-y-3">
                            <OpenCodeModelField
                                catalog={openCodeModels}
                                kind="speech"
                                value={opencodeTtsModel}
                                onSelect={(model) => {
                                    setOpenCodePreviewError(null);
                                    setOpencodeTtsModel(model.id, model.voices[0] ?? '');
                                }}
                                onRetry={reloadOpenCodeModels}
                            />
                        </div>
                    )}
                    {voiceProvider === 'local' && <VoiceModelList models={localTtsModels.models}
                        request={localTtsModels.request} requestingId={localTtsModels.requestingId} />}
                    {voiceProvider === 'opencode' || voiceProvider === 'openai-compatible' ? voiceField : (
                        <SettingsFieldRow label={t('settings.voice.page.field.voice')}>{voiceField}</SettingsFieldRow>
                    )}
                    {localPreviewError}
                    <SettingsFieldRow label={t('settings.voice.page.field.ttsInputMode')}>
                        <SettingsChipGroup
                            value={ttsInputMode}
                            onChange={setTtsInputMode}
                            aria-label={t('settings.voice.page.field.ttsInputMode')}
                            options={[
                                { value: 'sanitized', label: t('settings.voice.page.field.ttsInputModeSanitized') },
                                { value: 'raw', label: t('settings.voice.page.field.ttsInputModeRaw') },
                                { value: 'summarized', label: t('settings.voice.page.field.ttsInputModeSummarized') },
                            ]}
                        />
                    </SettingsFieldRow>
                    {(voiceProvider === 'openai' || voiceProvider === 'openai-compatible' || voiceProvider === 'opencode') && (
                        <SettingsCheckboxRow
                            checked={ttsChunkedMode}
                            onChange={setTtsChunkedMode}
                            label={t('settings.voice.page.field.ttsChunkedMode')}
                            ariaLabel={t('settings.voice.page.field.ttsChunkedModeAria')}
                            info={t('settings.voice.page.tooltip.ttsChunked')}
                        />
                    )}
                </div>
            )}
        </div>
    );
};
