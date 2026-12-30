import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { useConfigStore } from '@/stores/useConfigStore';

export const useStatusModelName = (model: { providerId: string; modelId: string } | null): string | null => {
    const provider = useConfigStore((state) => state.providers.find((candidate) => candidate.id === model?.providerId));
    if (!model) return null;
    return getProviderModelDisplayName(provider, model.modelId) || null;
};
