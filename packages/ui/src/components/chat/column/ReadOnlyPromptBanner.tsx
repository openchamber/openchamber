import React from 'react';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { StopIcon } from '@/components/icons/StopIcon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export const ReadOnlyPromptBanner: React.FC<{
    text: string;
    onStop?: () => void;
    stopLabel?: string;
    leading?: React.ReactNode;
    action?: React.ReactNode;
    topRows?: React.ReactNode;
}> = ({ text, onStop, stopLabel, leading, action, topRows }) => {
    const offline = useChatActionUnavailable();
    const { t } = useI18n();
    return (
    <div className="w-full py-3" data-composer-transient="">
        <div className="chat-input-column">
            <div className="overflow-hidden rounded-2xl border border-edge bg-[var(--surface-background)]">
            {topRows}
            <div className="flex items-center gap-2 px-4 py-3 typography-ui-label text-muted-foreground">
                {leading ? <span className="flex min-w-0 shrink-0 items-center gap-1.5">{leading}</span> : null}
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2">
                    <span className="min-w-0 flex-auto text-center">{text}</span>
                    {action}
                </div>
                {onStop ? (
                    <>
                    {offline ? <span className="typography-meta">{t('connection.unavailable.reconnectToStop')}</span> : null}
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                variant="destructive"
                                size="icon"
                                className="-my-1.5 -me-2 shrink-0"
                                onClick={onStop}
                                disabled={offline}
                                aria-label={stopLabel}
                            >
                                <StopIcon className="size-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={6}>{stopLabel}</TooltipContent>
                    </Tooltip>
                    </>
                ) : null}
            </div>
            </div>
        </div>
    </div>
    );
};
