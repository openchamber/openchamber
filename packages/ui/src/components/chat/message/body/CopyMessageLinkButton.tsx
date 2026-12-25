import React from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { useCopyConfirmation } from '../../useCopyConfirmation';

export const CopyMessageLinkButton: React.FC<{ onCopyLink: () => Promise<boolean> }> = ({ onCopyLink }) => {
    const { t } = useI18n();
    const { copied, confirm } = useCopyConfirmation();
    const copy = async () => {
        if (await onCopyLink()) confirm('link');
    };
    return (
        <span className="relative inline-flex">
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        data-visible={copied ? 'true' : undefined}
                        aria-label={t('chat.messageBody.actions.copyLink')}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                            event.stopPropagation();
                            event.preventDefault();
                            void copy();
                        }}
                    >
                        <Icon name={copied ? 'check' : 'link'} className="h-3 w-3" />
                    </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>{t(copied ? 'chat.messageBody.toast.linkCopied' : 'chat.messageBody.actions.copyLink')}</TooltipContent>
            </Tooltip>
            <span role="status" className="sr-only">{copied ? t('chat.messageBody.toast.linkCopied') : null}</span>
        </span>
    );
};
