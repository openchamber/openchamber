import React from 'react';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import { useI18n } from '@/lib/i18n';
import { isAutoModel } from '@/lib/routing/autoModel';
import { formatEffortLabel, getEffortToneClass } from './mobileControlsUtils';

interface MobileEffortButtonProps {
    onOpenThinking: () => void;
    className?: string;
}

export const MobileEffortButton: React.FC<MobileEffortButtonProps> = ({ onOpenThinking, className }) => {
    const { t } = useI18n();
    const currentProviderId = useConfigStore((state) => state.currentProviderId);
    const currentModelId = useConfigStore((state) => state.currentModelId);
    const hasVariants = useConfigStore((state) => state.getCurrentModelVariants().length > 0);
    const effectiveVariant = useConfigStore((state) => state.currentVariant);
    const variantSelection = useConfigStore((state) => state.currentVariantSelection);

    if (isAutoModel(currentProviderId, currentModelId) || !hasVariants) return null;

    const variant = variantSelection.override === null ? undefined : variantSelection.override ?? effectiveVariant;
    const label = variant ? formatEffortLabel(variant) : t('chat.modelControls.default');

    return (
        <button
            type="button"
            onClick={onOpenThinking}
            onMouseDown={(event) => event.preventDefault()}
            onPointerDownCapture={(event) => {
                if (event.pointerType === 'touch') {
                    event.preventDefault();
                }
            }}
            aria-label={`${t('chat.modelControls.thinking')}: ${label}`}
            className={cn(
                '-my-[5px] inline-flex h-9 min-w-0 flex-shrink-0 items-center gap-1 rounded-lg px-1.5',
                'typography-micro font-medium lowercase text-muted-foreground',
                'select-none transition-colors hover:text-foreground focus-visible:text-foreground',
                className,
            )}
        >
            <span aria-hidden="true" className="opacity-60">/</span>
            <span className={cn('whitespace-nowrap', getEffortToneClass(variant))}>{label}</span>
        </button>
    );
};
