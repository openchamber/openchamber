import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useQrDataUrl } from '@/hooks/useQrDataUrl';
import { safetyLink } from '@/lib/account/safetyLink';
import { useI18n } from '@/lib/i18n';
import {
  chooseSharePageContact,
  isSafetyCodeChanged,
  isSharingTurnedOff,
  type SharePageGroup,
  type ShareRecipient,
} from '@/lib/share-pages/api';

import { CopyCodeButton, SafetyCode, ScanCodeButton } from './ContactChoice';
import { canScanSafetyCode } from './safetyScan';

type ContactCode = NonNullable<ShareRecipient['contactCode']>;

function CodeQr({ code }: { code: ContactCode }) {
  const { t } = useI18n();
  const qr = useQrDataUrl(safetyLink(code));
  return qr ? <img src={qr} alt={t('chat.sharePage.contact.qrAlt')} className="size-28 shrink-0 rounded-md bg-white p-1" /> : null;
}

type Blocked = 'superseded' | 'blocked';

export function ContactCompare({ sessionId, callId, recipientId, label, code, onGroup, reload }: {
  sessionId: string;
  callId: string;
  recipientId: string;
  label: string;
  code: ContactCode;
  onGroup: (group: SharePageGroup) => void;
  reload: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [refused, setRefused] = React.useState<Blocked | null>(null);
  const blocked: Blocked | null = refused ?? (code.status === 'current' ? null : code.status);

  const markCompared = async () => {
    setBusy(true);
    try {
      onGroup(await chooseSharePageContact(sessionId, callId, recipientId, 'compared', code));
      setOpen(false);
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) setRefused('blocked');
      else if (error instanceof Error && isSafetyCodeChanged(error)) {
        setRefused('superseded');
        await reload();
      } else toast.error(t('chat.sharePage.contact.failed'), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  if (blocked === 'blocked') return null;
  if (blocked === 'superseded') {
    return <p className="mt-1 text-[0.8125rem] text-muted-foreground">{t('chat.sharePage.contact.supersededAfterSend')}</p>;
  }
  return (
    <div className="mt-1 flex min-w-0 flex-col gap-1.5 text-[0.8125rem]">
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="w-fit text-muted-foreground pointer-coarse:h-9"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="shield" className="size-3.5" />
        {t('chat.sharedPage.account.compare')}
        <Icon name="arrow-down-s" className={open ? 'size-3.5 rotate-180 transition-transform' : 'size-3.5 transition-transform'} />
      </Button>
      {open ? (
        <div className="flex flex-col gap-2 rounded-lg bg-[var(--interactive-hover)] px-2.5 py-2">
          <p dir="auto" className="text-muted-foreground oc-ui-start-align">{t('chat.sharedPage.account.compareHint', { label })}</p>
          <div className="flex flex-wrap items-center gap-3">
            {canScanSafetyCode() ? null : <CodeQr code={code} />}
            <span className="flex min-w-0 flex-wrap items-center gap-x-2">
              <SafetyCode code={code.safetyCode} />
              <CopyCodeButton code={code.safetyCode} />
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" disabled={busy} onClick={() => { void markCompared(); }}>
              {busy ? <Spinner className="size-3.5" aria-hidden /> : null}
              {t('chat.sharedPage.account.codesMatch')}
            </Button>
            <ScanCodeButton shown={code} disabled={busy} onMatch={() => { void markCompared(); }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
