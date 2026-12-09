import React from 'react';

import { formatEffortLabel } from '@/components/chat/mobileControlsUtils';
import { Icon } from '@/components/icon/Icon';
import { PICKER_SECTION_HEADER_CLASS } from '@/components/ui/MobileSheetList';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';

interface ThinkingLevelMenuProps {
    variants: string[];
    value: string | undefined;
    onSelect: (variant: string | undefined) => void;
    trigger: React.ReactElement;
    triggerIsButton?: boolean;
    contentProps?: Pick<React.ComponentProps<typeof DropdownMenuContent>, 'side' | 'align' | 'alignOffset' | 'portalToBody'>;
    tooltip?: React.ReactNode;
    keyHints?: { shortcut?: string };
}

export const ThinkingLevelMenu: React.FC<ThinkingLevelMenuProps> = ({
    variants,
    value,
    onSelect,
    trigger,
    triggerIsButton = true,
    contentProps,
    tooltip,
    keyHints,
}) => {
    const { t } = useI18n();
    const menuTrigger = <DropdownMenuTrigger asChild nativeButton={triggerIsButton}>{trigger}</DropdownMenuTrigger>;
    const menu = (
        <DropdownMenu>
            {tooltip ? <TooltipTrigger asChild>{menuTrigger}</TooltipTrigger> : menuTrigger}
            <DropdownMenuContent align="start" {...contentProps} className="w-max min-w-[10rem] max-w-[calc(100vw-2rem)]">
                <DropdownMenuLabel className={PICKER_SECTION_HEADER_CLASS}>{t('chat.modelControls.thinking')}</DropdownMenuLabel>
                {[undefined, ...variants].map((option) => (
                    <DropdownMenuItem key={option ?? ''} className="typography-meta" onSelect={() => onSelect(option)}>
                        <span className="min-w-0 flex-1 truncate font-medium lowercase text-foreground">
                            {option ? formatEffortLabel(option) : t('chat.modelControls.default')}
                        </span>
                        {option === value ? <Icon name="check" className="size-4 flex-shrink-0 text-inherit" /> : null}
                    </DropdownMenuItem>
                ))}
                {keyHints ? (
                    <div className="-mx-1 -mb-1 mt-1 flex items-center gap-x-4 overflow-hidden whitespace-nowrap border-t border-edge-muted px-3 pt-1 pb-1.5 typography-micro text-muted-foreground">
                        <span>{t('chat.modelControls.keyboardHintNavigate')}</span>
                        {keyHints.shortcut ? <span>{t('chat.modelControls.keyboardHintSwitchThinking', { shortcut: keyHints.shortcut })}</span> : null}
                    </div>
                ) : null}
            </DropdownMenuContent>
        </DropdownMenu>
    );

    if (!tooltip) return menu;
    return (
        <Tooltip delayDuration={600}>
            {menu}
            <TooltipContent side="top">{tooltip}</TooltipContent>
        </Tooltip>
    );
};
