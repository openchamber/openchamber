import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { compareReceivedPageSender, type ReceivedPage, type ReceivedPageSender as Sender } from '@/lib/received-pages/api';
import { isSafetyCodeChanged, SharePageRequestError } from '@/lib/share-pages/api';

import { OpenChamberBadge } from '../accountBadges';
import { CopyCodeButton, SafetyCode, ScanCodeButton } from '../ContactChoice';

export function ReceivedPageSender({ receivedId, sender, onPage, reload }: {
  receivedId: string;
  sender: Sender;
  onPage: (page: ReceivedPage) => void;
  reload: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [codeChanged, setCodeChanged] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const compared = sender.contact === 'confirmed';
  const keysChanged = sender.contact === 'keys-changed';

  const markCompared = async () => {
    setBusy(true);
    try {
      onPage(await compareReceivedPageSender(receivedId, sender));
      setCodeChanged(false);
      setProblem(null);
      setOpen(false);
    } catch (error) {
      if (error instanceof SharePageRequestError && error.code === 'keys_changed_since_page') {
        setProblem(t('chat.sharedPage.account.keysChangedSincePage'));
      } else if (error instanceof Error && isSafetyCodeChanged(error)) {
        setCodeChanged(true);
        await reload();
      } else toast.error(t('chat.sharedPage.account.compareFailed'), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex shrink-0 flex-col gap-1.5 px-3 pt-1.5 text-[0.8125rem]">
      <div className="flex min-w-0 items-center gap-1.5">
        <span dir="auto" className="min-w-0 truncate text-foreground">{t('chat.sharedPage.account.from', { label: sender.label })}</span>
        <OpenChamberBadge />
        {compared ? (
          <span className="ms-auto flex shrink-0 items-center gap-1 text-muted-foreground">
            <Icon name="shield-check" className="size-3.5" />
            {t('chat.sharedPage.account.compared')}
          </span>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="ms-auto shrink-0 text-muted-foreground pointer-coarse:h-9"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <Icon name="shield" className="size-3.5" />
            {t('chat.sharedPage.account.compare')}
            <Icon name="arrow-down-s" className={open ? 'size-3.5 rotate-180 transition-transform' : 'size-3.5 transition-transform'} />
          </Button>
        )}
      </div>
      {keysChanged ? (
        <p className="flex min-w-0 items-center gap-1 text-[var(--status-warning)]">
          <Icon name="alert" className="size-3.5 shrink-0" />
          <span className="min-w-0">{t('chat.sharedPage.account.keysChanged')}</span>
        </p>
      ) : null}
      {open && !compared ? (
        <div className="flex flex-col gap-2 rounded-lg bg-[var(--interactive-hover)] px-2.5 py-2">
          <p dir="auto" className="text-muted-foreground oc-ui-start-align">{t('chat.sharedPage.account.compareHint', { label: sender.label })}</p>
          {codeChanged ? <p className="text-[var(--status-warning)]">{t('chat.sharePage.contact.codeChanged')}</p> : null}
          {problem ? <p role="alert" className="text-[var(--status-warning)]">{problem}</p> : null}
          <div className="flex min-w-0 flex-col gap-0.5">
            {keysChanged && sender.previousSafetyCode ? (
              <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                <span className="text-muted-foreground">{t('chat.sharePage.contact.previousCode')}</span>
                <SafetyCode code={sender.previousSafetyCode} previous />
              </span>
            ) : null}
            <span className="flex min-w-0 flex-wrap items-center gap-x-2">
              {keysChanged ? <span className="text-muted-foreground">{t('chat.sharePage.contact.currentCode')}</span> : null}
              <SafetyCode code={sender.safetyCode} />
              <CopyCodeButton code={sender.safetyCode} />
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" disabled={busy} onClick={() => { void markCompared(); }}>
              {busy ? <Spinner className="size-3.5" aria-hidden /> : null}
              {t('chat.sharedPage.account.codesMatch')}
            </Button>
            <ScanCodeButton shown={sender} disabled={busy} onMatch={() => { void markCompared(); }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
