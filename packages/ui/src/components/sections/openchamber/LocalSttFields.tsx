import React from 'react';

import { Button } from '@/components/ui/button';
import { Radio } from '@/components/ui/radio';
import { Spinner } from '@/components/ui/spinner';
import { Icon } from '@/components/icon/Icon';
import { SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { useLocalSttModels } from '@/hooks/useLocalSttModels';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';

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

const RatingBar = ({ value, label }: { value: number; label: string }) => (
    <span className="flex items-center gap-1.5" title={`${label}: ${value}/5`}>
        <span className="typography-micro text-muted-foreground">{label}</span>
        <span
            className="h-1.5 w-8 flex-shrink-0 overflow-hidden rounded-full bg-[var(--interactive-border)]"
            aria-hidden="true"
        >
            <span
                className="block h-full rounded-full bg-[var(--primary-base)]"
                style={{ width: `${(value / 5) * 100}%` }}
            />
        </span>
    </span>
);

const LocalModelPicker = ({
    savedModelId,
    onSelect,
}: {
    savedModelId: string;
    onSelect: (modelId: string) => void;
}) => {
    const { t } = useI18n();
    const { models, activeModelId, requestingId, handleDownload, handleDelete } = useLocalSttModels(savedModelId);
    const selectedModelId = LOCAL_STT_MODELS.some((entry) => entry.id === savedModelId) ? savedModelId : activeModelId;

    return (
        <div
            role="radiogroup"
            aria-label={t('settings.voice.page.field.model')}
            className="grid w-full grid-cols-1 gap-2 @3xl:grid-cols-2"
        >
            {LOCAL_STT_MODELS.map((entry) => {
                const selected = selectedModelId === entry.id;
                const state = models.get(entry.id) ?? null;
                return (
                    <div
                        key={entry.id}
                        className={cn(
                            'flex items-start gap-2 rounded-lg px-3 py-2.5',
                            selected ? 'bg-interactive-selection text-interactive-selection-foreground' : 'oc-tile',
                        )}
                    >
                        <div
                            className="flex min-w-0 flex-1 cursor-pointer items-start gap-2"
                            role="button"
                            tabIndex={0}
                            onClick={() => onSelect(entry.id)}
                            onKeyDown={(e) => {
                                if (e.key === ' ' || e.key === 'Enter') {
                                    e.preventDefault();
                                    onSelect(entry.id);
                                }
                            }}
                        >
                            <div className="pt-0.5">
                                <Radio
                                    checked={selected}
                                    onChange={() => onSelect(entry.id)}
                                    ariaLabel={t(entry.labelKey)}
                                />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                                <div className="typography-ui-label whitespace-normal break-words text-foreground" title={t(entry.labelKey)}>
                                    {t(entry.labelKey)}
                                </div>
                                {entry.badgeKey ? (
                                    <span className="inline-block rounded-full bg-[var(--status-success)]/15 px-2 py-px text-[0.625rem] font-medium text-[var(--status-success)]">
                                        {t(entry.badgeKey)}
                                    </span>
                                ) : null}
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <RatingBar value={entry.accuracy} label={t('settings.voice.page.stt.meta.accuracy')} />
                                    <RatingBar value={entry.speed} label={t('settings.voice.page.stt.meta.speed')} />
                                    <span className="typography-micro tabular-nums text-muted-foreground">{entry.size}</span>
                                </div>
                                {state?.downloadError ? (
                                    <p className="typography-meta text-[var(--status-error)]">{state.downloadError}</p>
                                ) : null}
                            </div>
                        </div>
                        <div className="flex h-6 shrink-0 items-center gap-1">
                            {state?.installed ? (
                                <>
                                    <Icon
                                        name="checkbox-circle"
                                        className="h-4 w-4 flex-shrink-0 text-[var(--status-success)]"
                                        aria-label={t('settings.voice.page.stt.modelInstalled')}
                                    />
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        className="h-6 w-6 p-0 text-muted-foreground hover:text-[var(--status-error)]"
                                        disabled={requestingId === entry.id}
                                        onClick={() => { void handleDelete(entry.id); }}
                                        title={t('settings.voice.page.stt.modelDelete')}
                                        aria-label={t('settings.voice.page.stt.modelDelete')}
                                    >
                                        <Icon name="delete-bin" className="h-4 w-4" />
                                    </Button>
                                </>
                            ) : state?.downloading ? (
                                <span className="flex items-center gap-1.5">
                                    <Spinner className="h-3.5 w-3.5 text-muted-foreground" />
                                    <span className="typography-ui-compact tabular-nums text-muted-foreground">
                                        {state.downloadProgress != null ? `${state.downloadProgress}%` : ''}
                                    </span>
                                </span>
                            ) : (
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    className="h-6 w-6 p-0"
                                    disabled={requestingId === entry.id}
                                    onClick={() => { void handleDownload(entry.id); }}
                                    title={t('settings.voice.page.stt.modelDownload')}
                                    aria-label={t('settings.voice.page.stt.modelDownload')}
                                >
                                    <Icon name="download" className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export function LocalSttFields({ languageField }: { languageField: React.ReactNode }) {
    const { t } = useI18n();
    const sttLocalModel = useConfigStore((state) => state.sttLocalModel);
    const setSttLocalModel = useConfigStore((state) => state.setSttLocalModel);

    return (
        <>
            <SettingsStackedField label={t('settings.voice.page.field.model')} controlClassName="max-w-none">
                <LocalModelPicker savedModelId={sttLocalModel} onSelect={setSttLocalModel} />
            </SettingsStackedField>
            {LOCAL_STT_MODELS.find((entry) => entry.id === sttLocalModel)?.languageHint ? languageField : null}
        </>
    );
}
