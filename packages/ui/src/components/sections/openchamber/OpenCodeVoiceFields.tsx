import React from 'react';

import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsStackedField, SETTINGS_SELECT_ROW_TRIGGER_CLASS } from '@/components/sections/shared/SettingsSection';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import type { OpenCodeVoiceCatalog, OpenCodeVoiceModel } from '@/hooks/useOpenCodeVoiceModels';
import { useI18n } from '@/lib/i18n';
import { useConfigStore } from '@/stores/useConfigStore';
import { cn } from '@/lib/utils';
import { VOICE_TEXT_INPUT_CLASS } from './CompatibleVoiceField';

const CUSTOM_VOICE_ITEM = 'custom';
const VOICE_ITEM_PREFIX = 'voice:';

type ModelFieldProps = {
    catalog: OpenCodeVoiceCatalog;
    kind: 'speech' | 'transcription';
    value: string;
    onSelect: (model: OpenCodeVoiceModel) => void;
    onRetry: () => void;
};

export function OpenCodeModelField({ catalog, kind, value, onSelect, onRetry }: ModelFieldProps) {
    const { t } = useI18n();
    const models = catalog.status === 'ready' ? catalog[kind] : [];
    const selected = models.find((model) => model.id === value);
    const missing = value !== '' && catalog.status === 'ready' && !selected;

    const note = (() => {
        switch (catalog.status) {
            case 'enterprise': return t('settings.voice.opencode.enterprise');
            case 'unsupported': return t('settings.voice.opencode.unsupported');
            case 'external': return t('settings.voice.opencode.external');
            case 'failed': return (
                <span className="flex items-start gap-2">
                    <span className="min-w-0">{t('settings.openchamber.tools.imageModel.loadFailed')}</span>
                    <SettingsInlineLink onClick={onRetry}>{t('settings.voice.page.voiceList.retry')}</SettingsInlineLink>
                </span>
            );
            case 'ready': return models.length === 0
                ? t(kind === 'speech' ? 'settings.voice.opencode.noSpeechModels' : 'settings.voice.opencode.noTranscriptionModels')
                : undefined;
            case 'loading': return undefined;
        }
    })();

    return (
        <SettingsStackedField
            settingsItem={kind === 'speech' ? 'voice.opencode-speech-model' : 'voice.opencode-transcription-model'}
            label={t('settings.voice.page.field.model')}
            description={note}
            descriptionPlacement="after"
        >
            <Select
                value={value}
                onValueChange={(id) => {
                    const model = models.find((candidate) => candidate.id === id);
                    if (model) onSelect(model);
                }}
                disabled={models.length === 0}
            >
                <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS} aria-label={t('settings.voice.page.field.model')}>
                    <SelectValue>
                        {() => {
                            if (missing) return t('settings.openchamber.tools.imageModel.unavailable', { model: value });
                            return selected?.name || value || t('settings.openchamber.tools.imageModel.placeholder');
                        }}
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {missing ? (
                        <SelectItem value={value} disabled>{t('settings.openchamber.tools.imageModel.unavailable', { model: value })}</SelectItem>
                    ) : null}
                    {models.map((model) => (
                        <SelectItem key={model.id} value={model.id}>
                            <span className="truncate">{model.name}</span>
                            <span className="ms-2 truncate typography-meta text-muted-foreground">{model.provider}</span>
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </SettingsStackedField>
    );
}

type VoiceFieldProps = { catalog: OpenCodeVoiceCatalog; error: string | null; children: React.ReactNode };

export function OpenCodeVoiceField({ catalog, error, children }: VoiceFieldProps) {
    const { t } = useI18n();
    const model = useConfigStore((state) => state.opencodeTtsModel);
    const voice = useConfigStore((state) => state.opencodeTtsVoice);
    const setVoice = useConfigStore((state) => state.setOpencodeTtsVoice);
    const [customFor, setCustomFor] = React.useState<string | null>(null);
    const voices = catalog.status === 'ready' ? catalog.speech.find((entry) => entry.id === model)?.voices ?? [] : [];
    const typed = voices.length === 0 || customFor === model || !voices.includes(voice);

    return (
        <SettingsStackedField
            label={t('settings.voice.page.field.voice')}
            info={t('settings.voice.opencode.voiceInfo')}
            description={error ? <span role="alert" className="break-words text-[var(--status-error)]">{error}</span> : undefined}
            descriptionPlacement="after"
        >
            {voices.length > 0 ? (
                <Select
                    value={typed ? CUSTOM_VOICE_ITEM : `${VOICE_ITEM_PREFIX}${voice}`}
                    onValueChange={(item) => {
                        if (item === CUSTOM_VOICE_ITEM) {
                            setCustomFor(model);
                            return;
                        }
                        setCustomFor(null);
                        setVoice(item.slice(VOICE_ITEM_PREFIX.length));
                    }}
                >
                    <SelectTrigger className={cn(SETTINGS_SELECT_ROW_TRIGGER_CLASS, 'shrink-0')} aria-label={t('settings.voice.page.field.voice')}>
                        <SelectValue>{typed ? t('settings.voice.page.field.voiceCustom') : voice}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {voices.map((id) => <SelectItem key={id} value={`${VOICE_ITEM_PREFIX}${id}`}>{id}</SelectItem>)}
                        <SelectSeparator />
                        <SelectItem value={CUSTOM_VOICE_ITEM}>{t('settings.voice.page.field.voiceCustom')}</SelectItem>
                    </SelectContent>
                </Select>
            ) : null}
            {typed ? (
                <input
                    type="text"
                    value={voice}
                    onChange={(event) => {
                        setCustomFor(model);
                        setVoice(event.target.value);
                    }}
                    placeholder={t('settings.voice.opencode.defaultVoice')}
                    aria-label={t(voices.length > 0 ? 'settings.voice.page.field.voiceCustomInput' : 'settings.voice.page.field.voice')}
                    dir="ltr"
                    className={VOICE_TEXT_INPUT_CLASS}
                />
            ) : null}
            {children}
        </SettingsStackedField>
    );
}
