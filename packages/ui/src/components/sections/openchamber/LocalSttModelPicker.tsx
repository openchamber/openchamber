import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { Radio } from '@/components/ui/radio';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { cn } from '@/lib/utils';
import { LOCAL_STT_MODELS, type DictationModelState } from './localSttModels';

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

export const LocalModelPicker = ({
    savedModelId,
    onSelect,
}: {
    savedModelId: string;
    onSelect: (modelId: string) => void;
}) => {
    const { t } = useI18n();
    const [models, setModels] = useState<Map<string, DictationModelState>>(new Map());
    const [activeModelId, setActiveModelId] = useState<string | null>(null);
    const [requestingId, setRequestingId] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        try {
            const response = await runtimeFetch('/api/dictation/status', {
                query: { provider: 'local', localModel: savedModelId },
            });
            if (!response.ok) {
                return;
            }
            const data = await response.json();
            if (Array.isArray(data?.models)) {
                setModels(new Map(data.models.map((m: DictationModelState) => [m.id, m])));
            }
            setActiveModelId(data?.activeModel ?? null);
        } catch {
            return;
        }
    }, [savedModelId]);

    const visibleModels = models.size > 0
        ? LOCAL_STT_MODELS.filter((entry) => models.has(entry.id))
        : LOCAL_STT_MODELS;
    const selectedModelId = visibleModels.some((entry) => entry.id === savedModelId) ? savedModelId : activeModelId;

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const anyDownloading = Array.from(models.values()).some((m) => m.downloading);
    useEffect(() => {
        if (!anyDownloading) {
            return;
        }
        const interval = setInterval(() => {
            void refresh();
        }, 2000);
        return () => clearInterval(interval);
    }, [anyDownloading, refresh]);

    const handleDownload = async (modelId: string) => {
        setRequestingId(modelId);
        try {
            await runtimeFetch(`/api/dictation/models/${encodeURIComponent(modelId)}/download`, {
                method: 'POST',
            });
            await refresh();
        } catch {
            return;
        } finally {
            setRequestingId(null);
        }
    };

    const handleDelete = async (modelId: string) => {
        setRequestingId(modelId);
        try {
            await runtimeFetch(`/api/dictation/models/${encodeURIComponent(modelId)}`, {
                method: 'DELETE',
            });
            await refresh();
        } catch {
            return;
        } finally {
            setRequestingId(null);
        }
    };

    return (
        <div
            role="radiogroup"
            aria-label={t('settings.voice.page.field.model')}
            className="grid w-full grid-cols-1 gap-2 @3xl:grid-cols-2"
        >
            {visibleModels.map((entry) => {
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
                                <div className="typography-ui-label truncate text-foreground" title={t(entry.labelKey)}>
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
                                        {state.downloadProgress !== null ? `${state.downloadProgress}%` : ''}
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
