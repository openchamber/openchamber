import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';

export const useStatusModelName = (model: { providerId: string; modelId: string } | null): string | null => {
    const isMobile = useUIStore((state) => state.isMobile);
    const provider = useConfigStore((state) => state.providers.find((candidate) => candidate.id === model?.providerId));
    if (isMobile || !model) return null;
    return getProviderModelDisplayName(provider, model.modelId) || null;
};
