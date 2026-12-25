import React from 'react';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import { getModelDisplayName } from './mobileControlsUtils';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { useI18n } from '@/lib/i18n';
import { isAutoModel } from '@/lib/routing/autoModel';
import { Icon } from '@/components/icon/Icon';
import { spaceOfferAllows, useActiveSpaceTarget, useSpaceModelOffer } from '@/lib/spaces/space-model-offer';
import { useModelMissingFromCatalog } from './agentAvailability';
import { useChatSessionSelection } from './chatColumnSession';

interface MobileModelButtonProps {
    onOpenModel: () => void;
    className?: string;
    model?: { providerId: string; modelId: string } | null;
}

export const MobileModelButton: React.FC<MobileModelButtonProps> = ({ onOpenModel, className, model }) => {
    const { t } = useI18n();
    const currentModelId = useConfigStore((state) => model === undefined ? state.currentModelId : model?.modelId);
    const currentProviderId = useConfigStore((state) => model === undefined ? state.currentProviderId : model?.providerId);
    const providers = useConfigStore((state) => state.providers);
    const currentProvider = providers.find((provider) => provider.id === currentProviderId);
    const isAuto = isAutoModel(currentProviderId, currentModelId);
    const modelLabel = isAuto
        ? t('chat.modelControls.autoModel')
        : getModelDisplayName(currentProvider, currentModelId, t('chat.modelControls.selectModel'));
    const columnDirectory = useChatSessionSelection().directory ?? undefined;
    const modelUnavailable = useModelMissingFromCatalog(model === undefined ? undefined : columnDirectory, currentProviderId, currentModelId);
    const activeTarget = useActiveSpaceTarget();
    const spaceTarget = React.useMemo(() => {
        if (model === undefined) return activeTarget;
        return columnDirectory ? { requestId: null, directory: columnDirectory } : null;
    }, [activeTarget, columnDirectory, model]);
    const offer = useSpaceModelOffer(spaceTarget);
    const refusedBySpace = Boolean(currentProviderId) && !spaceOfferAllows(offer, currentProviderId ?? '');
    const unavailableText = refusedBySpace ? t('spaces.modelPicker.modelRefused', { model: modelLabel }) : modelUnavailable
        ? t('chat.modelControls.modelUnavailable', { model: modelLabel })
        : undefined;

    return (
        <button
            type="button"
            onClick={onOpenModel}
            onMouseDown={(event) => event.preventDefault()}
            onPointerDownCapture={(event) => {
                if (event.pointerType === 'touch') {
                    event.preventDefault();
                }
            }}
            className={cn(
                'inline-flex h-9 -my-[5px] min-h-0 min-w-0 items-stretch',
                'rounded-lg',
                'typography-micro font-medium text-foreground/80',
                'transition-colors hover:text-foreground focus-visible:text-foreground',
                className
            )}
            title={unavailableText ?? modelLabel}
            aria-label={unavailableText}
        >
            <span className="flex h-full w-full min-w-0 items-center gap-1">
                {unavailableText ? (
                    <Icon name="error-warning" className="size-4 flex-shrink-0 text-[var(--status-warning)]" />
                ) : currentProviderId && !isAuto ? (
                    <ProviderLogo providerId={currentProviderId} className="size-4 flex-shrink-0" />
                ) : null}
                <span className="truncate">{modelLabel}</span>
            </span>
        </button>
    );
};
