import * as React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { REFERENCE_META_TEXT } from './referencePickerItems';

export const CopyReferenceLinkButton: React.FC<{ url: string; className?: string }> = ({ url, className }) => {
    const { t } = useI18n();
    const [copied, confirmCopied] = useTransientFlag();
    const copyLink = async () => {
        const result = await copyTextToClipboard(url);
        if (result.ok) confirmCopied();
        else toast.error(t('references.link.copyFailed'));
    };
    return (
        <>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md hover:text-foreground', REFERENCE_META_TEXT, className)}
                        aria-label={t('references.link.copy')}
                        onClick={() => void copyLink()}
                    >
                        <Icon name={copied ? 'check' : 'link'} className="size-3.5" />
                    </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>{t(copied ? 'references.link.copied' : 'references.link.copy')}</TooltipContent>
            </Tooltip>
            <span role="status" className="sr-only">{copied ? t('references.link.copied') : null}</span>
        </>
    );
};
