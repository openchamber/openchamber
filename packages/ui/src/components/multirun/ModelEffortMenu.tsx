import React from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { Icon } from '@/components/icon/Icon';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { getEffortToneClass } from '@/components/chat/mobileControlsUtils';
import { listModelVariantIds } from '@/lib/modelVariants';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';

export function ModelEffortMenu({ providerID, modelID, variant, onChange, appearance = 'inline', disabled = false, tooltip }: {
  providerID: string;
  modelID: string;
  variant: string | undefined;
  onChange: (variant: string | undefined) => void;
  appearance?: 'inline' | 'trigger';
  disabled?: boolean;
  tooltip?: string;
}): React.ReactNode {
  const { t } = useI18n();
  const variants = useConfigStore(React.useCallback((state) => {
    const model = state.providers.find((provider) => provider.id === providerID)?.models.find((entry) => entry.id === modelID);
    return listModelVariantIds(model?.variants).join('\n');
  }, [modelID, providerID]));
  if (!variants) return null;
  const label = variant ?? t('multirun.modelMultiSelect.variant.default');
  const trigger = (
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        disabled={disabled}
        className={appearance === 'trigger'
          ? cn(dropdownTriggerVariants({ size: 'default' }), 'w-fit gap-1.5')
          : 'oc-control-focus inline-flex h-4 items-center gap-0.5 rounded-sm px-0.5 text-muted-foreground outline-none enabled:hover:text-foreground disabled:opacity-50'}
        aria-label={t('chat.parallel.models.effortAria', { effort: label })}
      >
        <Icon name="brain-ai-3" className={appearance === 'trigger' ? 'size-3.5' : 'size-3'} />
        <span className={cn('max-w-[6rem] truncate', variant && getEffortToneClass(variant))}>{label}</span>
        {appearance === 'trigger' ? <Icon name="arrow-down-s" /> : null}
      </button>
    </DropdownMenuTrigger>
  );
  return (
    <DropdownMenu>
      {tooltip ? <HoverTooltip label={tooltip}>{trigger}</HoverTooltip> : trigger}
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => onChange(undefined)}>
          <span className="min-w-0 flex-1 truncate">{t('multirun.modelMultiSelect.variant.default')}</span>
          <span className="flex size-4 shrink-0">{variant === undefined ? <Icon name="check" className="size-4" /> : null}</span>
        </DropdownMenuItem>
        {variants.split('\n').map((entry) => (
          <DropdownMenuItem key={entry} onSelect={() => onChange(entry)}>
            <span className="min-w-0 flex-1 truncate">{entry}</span>
            <span className="flex size-4 shrink-0">{variant === entry ? <Icon name="check" className="size-4" /> : null}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
