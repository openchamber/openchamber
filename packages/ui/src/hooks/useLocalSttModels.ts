import { useCallback, useEffect, useState } from 'react';
import { runtimeFetch } from '@/lib/runtime-fetch';

export interface DictationModelState {
    id: string;
    description?: string;
    installed: boolean;
    downloading: boolean;
    downloadProgress: number | null;
    downloadError: string | null;
}

export function useLocalSttModels(savedModelId: string) {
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

    return { models, activeModelId, requestingId, handleDownload, handleDelete };
}
