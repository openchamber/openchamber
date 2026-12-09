import React from 'react';
import type { QuotaProviderId, UsageLimitReset } from '@/types';
import { QuotaActionError, spendLimitReset } from '@/lib/quota/fetchQuota';
import { formatQuotaResetLabel } from '@/lib/quota';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useQuotaStore, type QuotaMachine } from '@/stores/useQuotaStore';
import { useUIStore } from '@/stores/useUIStore';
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

const AVAILABLE_LABEL_KEY = {
  session: 'chat.workStatus.usage.limitReset.session',
  weekly: 'chat.workStatus.usage.limitReset.weekly',
  general: 'chat.workStatus.usage.limitReset.general',
} as const;

export const UsageLimitResetButton: React.FC<{
  provider: { providerId: QuotaProviderId; providerName: string };
  reset: UsageLimitReset;
  account: string;
  machine: QuotaMachine;
  onSettled: () => Promise<void>;
}> = ({ provider, reset, account, machine, onSettled }) => {
  const { t } = useI18n();
  const fetchProviderQuota = useQuotaStore((state) => state.fetchProviderQuota);
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const spending = React.useRef(false);

  const spendable = Boolean(reset.spendable && account) && !isVSCodeRuntime();
  const available = reset.kind === 'model'
    ? t('chat.workStatus.usage.limitReset.model', { model: reset.model ?? '' })
    : t(AVAILABLE_LABEL_KEY[reset.kind]);
  const until = formatQuotaResetLabel(reset.expiresAt, null, timeFormatPreference);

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

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex shrink-0">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-6 shrink-0 text-muted-foreground"
              onClick={() => setConfirming(true)}
              disabled={pending || !spendable}
              aria-label={`${spendable ? `${t('chat.workStatus.usage.limitReset.use')}. ` : ''}${available}: ${reset.count}`}
            >
              <Icon name={pending ? 'loader-4' : 'restart'} className={pending ? 'size-[13px] animate-spin' : 'size-[13px]'} />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          <span className="flex flex-col gap-0.5">
            {spendable ? <span>{t('chat.workStatus.usage.limitReset.use')}</span> : null}
            <span>{available}: {reset.count}</span>
            {until ? <span>{t('chat.workStatus.usage.limitReset.until', { date: until })}</span> : null}
          </span>
        </TooltipContent>
      </Tooltip>
      {spendable ? (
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
      ) : null}
    </>
  );
};
