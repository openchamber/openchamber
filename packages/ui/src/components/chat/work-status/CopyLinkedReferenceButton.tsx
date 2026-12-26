import React from 'react';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { useCopyConfirmation } from '../useCopyConfirmation';

export function CopyLinkedReferenceButton({ url }: { url: string }) {
  const { t } = useI18n();
  const { copied, confirm } = useCopyConfirmation();
  const done = copied === url;
  const copy = async () => {
    const result = await copyTextToClipboard(url);
    if (result.ok) confirm(url);
    else toast.error(t('references.link.copyFailed'));
  };
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={t('references.link.copy')}
            onClick={(event) => {
              event.stopPropagation();
              void copy();
            }}
            className="oc-control-focus absolute inset-e-full shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-[color,opacity] hover:text-foreground pointer-coarse:static group-has-[:focus-visible]/linked:opacity-100 group-hover/linked:opacity-100 pointer-coarse:p-2 pointer-coarse:opacity-100"
          >
            <Icon name={done ? 'check' : 'link'} className="size-[0.8125rem]" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>{t(done ? 'references.link.copied' : 'references.link.copy')}</TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">{done ? t('references.link.copied') : null}</span>
    </>
  );
}
