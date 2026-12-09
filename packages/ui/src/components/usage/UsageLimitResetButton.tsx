import React from 'react';
import type { QuotaProviderId, UsageLimitReset } from '@/types';
import { QuotaActionError, spendLimitReset } from '@/lib/quota/fetchQuota';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useQuotaStore, type QuotaMachine } from '@/stores/useQuotaStore';
import { useI18n } from '@/lib/i18n';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/components/ui';

const CONFIRM_MESSAGE_KEY = {
  session: 'chat.workStatus.usage.limitReset.confirm.session',
  weekly: 'chat.workStatus.usage.limitReset.confirm.weekly',
  general: 'chat.workStatus.usage.limitReset.confirm.general',
} as const;

export const useLimitResetButton = (
  provider: { providerId: QuotaProviderId; providerName: string },
  reset: UsageLimitReset,
  { account, machine, onSettled }: { account: string; machine: QuotaMachine; onSettled: () => Promise<void> },
) => {
  const { t } = useI18n();
  const fetchProviderQuota = useQuotaStore((state) => state.fetchProviderQuota);
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const spending = React.useRef(false);

  if (!reset.spendable || !account || isVSCodeRuntime()) return { button: null, dialog: null };

  const spend = async () => {
    if (spending.current) return;
    spending.current = true;
    setConfirming(false);
    setPending(true);
    let maybeSpent = true;
    try {
      await spendLimitReset(provider.providerId, reset, account, machine);
      toast.success(t('chat.workStatus.usage.limitReset.used'));
    } catch (error) {
      const description = error instanceof Error ? error.message : '';
      maybeSpent = !(error instanceof QuotaActionError) || error.code === 'RESET_UNCONFIRMED' || (error.code === undefined && error.status >= 500);
      if (maybeSpent) toast.warning(t('chat.workStatus.usage.limitReset.unconfirmed'), { description });
      else toast.error(t('chat.workStatus.usage.limitReset.useFailed'), { description });
    }
    try {
      await Promise.all([fetchProviderQuota(provider.providerId, maybeSpent, machine), onSettled()]);
    } finally {
      spending.current = false;
      setPending(false);
    }
  };

  const button = (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-6 shrink-0 text-muted-foreground"
            onClick={() => setConfirming(true)}
            disabled={pending}
            aria-label={t('chat.workStatus.usage.limitReset.use')}
          >
            <Icon name={pending ? 'loader-4' : 'restart'} className={pending ? 'size-[13px] animate-spin' : 'size-[13px]'} />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{t('chat.workStatus.usage.limitReset.use')}</TooltipContent>
    </Tooltip>
  );

  const dialog = (
    <Dialog open={confirming} onOpenChange={(open) => { if (!open) setConfirming(false); }}>
      <DialogContent data-work-status-popup className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('chat.workStatus.usage.limitReset.confirm.title')}</DialogTitle>
          <DialogDescription>
            {reset.kind === 'model'
              ? t('chat.workStatus.usage.limitReset.confirm.model', { provider: provider.providerName, model: reset.model ?? '' })
              : t(CONFIRM_MESSAGE_KEY[reset.kind], { provider: provider.providerName })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button size="sm" variant="outline" autoFocus onClick={() => setConfirming(false)}>{t('dialog.common.actions.cancel')}</Button>
          <Button size="sm" onClick={() => void spend()}>{t('chat.workStatus.usage.limitReset.confirm.action')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { button, dialog };
};
