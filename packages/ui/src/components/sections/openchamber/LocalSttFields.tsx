import React from 'react';
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n';
import type { useLocalSttModels } from '@/hooks/useLocalSttModels';
import { useConfigStore } from '@/stores/useConfigStore';
import { VoiceModelList } from './VoiceModelList';

const LOCAL_STT_MODELS = [
    {
        id: 'parakeet-tdt-0.6b-v2-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetV2',
        badgeKey: 'settings.voice.page.stt.badge.bestForEnglish',
        accuracy: 5,
        speed: 5,
        size: '460 MB',
        languageHint: false,
    },
    {
        id: 'parakeet-ultra-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetUltra',
        badgeKey: 'settings.voice.page.stt.badge.bestForMultilingual',
        accuracy: 5,
        speed: 4,
        size: '485 MB',
        languageHint: false,
    },
    {
        id: 'parakeet-uk-v3-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetUkV3',
        badgeKey: null,
        accuracy: 4,
        speed: 4,
        size: '671 MB',
        languageHint: false,
    },
    {
        id: 'parakeet-tdt-0.6b-v3-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetV3',
        badgeKey: null,
        accuracy: 4,
        speed: 4,
        size: '465 MB',
        languageHint: false,
    },
    {
        id: 'whisper-large-v3-turbo-int8',
        labelKey: 'settings.voice.page.stt.model.whisperTurbo',
        badgeKey: null,
        accuracy: 4,
        speed: 1,
        size: '1 GB',
        languageHint: true,
    },
    {
        id: 'qwen3-asr-0.6b-int8',
        labelKey: 'settings.voice.page.stt.model.qwen3Asr',
        badgeKey: null,
        accuracy: 4,
        speed: 3,
        size: '1 GB',
        languageHint: true,
    },
    {
        id: 'whisper-tiny-int8',
        labelKey: 'settings.voice.page.stt.model.whisperTiny',
        badgeKey: null,
        accuracy: 2,
        speed: 4,
        size: '115 MB',
        languageHint: true,
    },
] as const;

const nativeModels = [
    { id: 'parakeet-tdt-0.6b-v3-Q8_0', labelKey: 'settings.voice.page.stt.model.parakeetV3', size: '740 MB', languageHint: false, badgeKey: null },
    { id: 'whisper-large-v3-turbo-Q8_0', labelKey: 'settings.voice.page.stt.model.whisperTurbo', size: '886 MB', languageHint: true, badgeKey: null },
] as const;

const european = 'bg hr cs da nl en et fi fr de el hu it lv lt mt pl pt ro sk sl es sv ru uk';
const whisper = 'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su';
function recognitionLanguages(id: string) {
    if (id.startsWith('whisper')) return whisper.split(' ');
    if (id.startsWith('qwen')) return 'zh en yue ar de fr es pt id it ko ru th vi ja tr hi ms nl sv da fi pl cs fil fa el ro hu mk'.split(' ');
    if (id === 'parakeet-uk-v3-int8') return ['uk', 'en'];
    if (id.endsWith('v2-int8')) return ['en'];
    return european.split(' ');
}

export function LocalSttFields({ catalog, languageField, compact = false }: {
    catalog: ReturnType<typeof useLocalSttModels>; languageField?: React.ReactNode; compact?: boolean;
}) {
    const { t } = useI18n();
    const saved = useConfigStore(state => state.sttLocalModel);
    const select = useConfigStore(state => state.setSttLocalModel);
    const offline = catalog.recognition.some(m => m.offline);
    const installedNative = nativeModels.filter(entry => catalog.recognition.some(m => m.id === entry.id && m.offline && m.installed));
    const entries = [...installedNative, ...LOCAL_STT_MODELS.filter(entry => !offline || catalog.recognition.some(m => m.id === entry.id))];
    const selected = entries.find(m => m.id === saved)
        ?? entries.find(m => m.id === catalog.activeModel) ?? (offline ? entries[0] : undefined) ?? LOCAL_STT_MODELS[1];
    const models = entries.map(entry => {
        const status = catalog.recognition.find(m => m.id === entry.id);
        return {
            ...entry, installed: false, downloading: false, downloadError: null, downloadProgress: null, ...status,
            description: t(entry.labelKey), languages: recognitionLanguages(entry.id),
            externallyManaged: installedNative.some(m => m.id === entry.id),
            recommendation: entry.badgeKey ? t(entry.badgeKey) : undefined,
        };
    });
    const needsSelection = offline && !models.some(m => m.id === saved && m.installed);
    if (compact) return (
        <div className="min-w-0">
            <Select value={needsSelection ? '' : selected.id} onValueChange={id => { if (id) select(id); }}>
                <SelectTrigger className="h-7 w-fit min-w-0 max-w-full" aria-label={t('settings.voice.page.recognition')}>
                    <SelectValue>{needsSelection ? t('settings.agents.modelSelector.title') : t(selected.labelKey)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {models.filter(m => m.installed || (!offline && m.id === selected.id)).map(m =>
                        <SelectItem key={m.id} value={m.id}>{m.description}</SelectItem>)}
                </SelectContent>
            </Select>
        </div>
    );
    return <>
        <VoiceModelList models={models} selected={offline ? saved : selected.id} onSelect={select} request={catalog.request} requestingId={catalog.requestingId} />
        {selected.languageHint && languageField}
    </>;
}
