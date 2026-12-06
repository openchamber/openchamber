import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import {
  chooseSharePageContact,
  isSafetyCodeChanged,
  isSharingTurnedOff,
  type SharePageGroup,
  type ShareContactAction,
  type ShareRecipient,
} from '@/lib/share-pages/api';

import { canScanSafetyCode, scanSafetyCode } from './safetyScan';

export function SafetyCode({ code, previous = false }: { code: string; previous?: boolean }) {
  return (
    <span dir="ltr" className={previous ? 'font-mono text-muted-foreground line-through' : 'font-mono font-medium tracking-wide text-foreground'}>
      {code}
    </span>
  );
}

export function CopyCodeButton({ code }: { code: string }) {
  const { t } = useI18n();
  const copy = async () => {
    const result = await copyTextToClipboard(code);
    if (result.ok) toast.success(t('chat.sharePage.contact.copied'));
    else toast.error(t('chat.sharePage.copyFailed'));
  };
  return (
    <Button type="button" size="xs" variant="ghost" className="shrink-0 pointer-coarse:size-9" aria-label={t('chat.sharePage.contact.copyCode')} title={t('chat.sharePage.contact.copyCode')} onClick={() => { void copy(); }}>
      <Icon name="file-copy" className="size-3.5" />
    </Button>
  );
}

export function ScanCodeButton({ shown, disabled, onMatch }: {
  shown: { accountId: string | null; root: string | null };
  disabled: boolean;
  onMatch: () => void;
}) {
  const { t } = useI18n();
  const [problem, setProblem] = React.useState<string | null>(null);
  const root = shown.root;
  if (!root || !canScanSafetyCode()) return null;
  const scan = async () => {
    setProblem(null);
    const outcome = await scanSafetyCode({ accountId: shown.accountId, root });
    if (outcome === 'match') onMatch();
    else if (outcome === 'mismatch') setProblem(t('chat.sharePage.contact.scanMismatch'));
    else if (outcome === 'invalid') setProblem(t('chat.sharePage.contact.scanInvalid'));
    else if (outcome === 'failed') setProblem(t('chat.sharePage.contact.scanFailed'));
  };
  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => { void scan(); }}>
        <Icon name="scan-2" className="size-3.5" />
        {t('chat.sharePage.contact.scan')}
      </Button>
      {problem ? <p role="alert" className="basis-full text-[var(--status-error)]">{problem}</p> : null}
    </>
  );
}

type ChoiceRecipient = Pick<ShareRecipient, 'recipientId' | 'email' | 'label' | 'status' | 'confirm'>;

export function ContactChoice({ sessionId, callId, recipient, onGroup, reload, onTurnedOff }: {
  sessionId: string;
  callId: string;
  recipient: ChoiceRecipient;
  onGroup: (group: SharePageGroup) => void;
  reload: () => void | Promise<void>;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = React.useState<ShareContactAction | null>(null);
  const [codeChanged, setCodeChanged] = React.useState(false);
  const email = recipient.email ?? recipient.label;
  const confirm = recipient.status === 'confirm' ? recipient.confirm : null;

  const choose = async (action: ShareContactAction) => {
    setBusy(action);
    try {
      onGroup(await chooseSharePageContact(sessionId, callId, recipient.recipientId, action, confirm));
      setCodeChanged(false);
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) onTurnedOff(error);
      else if (error instanceof Error && isSafetyCodeChanged(error)) {
        setCodeChanged(true);
        await reload();
      } else toast.error(t('chat.sharePage.contact.failed'), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const button = (action: ShareContactAction, label: string, variant: 'default' | 'outline' | 'ghost') => (
    <Button type="button" size="sm" variant={variant} disabled={busy !== null} onClick={() => { void choose(action); }}>
      {busy === action ? <Spinner className="size-3.5" aria-hidden /> : null}
      {label}
    </Button>
  );

  if (recipient.status === 'no-account') {
    return (
      <div className="mt-1.5 flex flex-col gap-2 rounded-lg bg-[var(--status-warning-background)] px-2.5 py-2 text-[0.8125rem]">
        <p dir="auto" className="text-foreground oc-ui-start-align">{t('chat.sharePage.contact.noAccount', { email })}</p>
        <div className="flex flex-wrap gap-1.5">{button('use-link', t('chat.sharePage.contact.useLink'), 'outline')}</div>
      </div>
    );
  }
  if (!confirm) return null;
  const keysChanged = confirm.reason === 'keys-changed';
  return (
    <div className="mt-1.5 flex flex-col gap-2 rounded-lg bg-[var(--status-warning-background)] px-2.5 py-2 text-[0.8125rem]">
      <p dir="auto" className="text-foreground oc-ui-start-align">
        {keysChanged ? t('chat.sharePage.contact.keysChanged', { email }) : t('chat.sharePage.contact.firstContact', { email })}
      </p>
      {codeChanged ? <p className="text-[var(--status-warning)]">{t('chat.sharePage.contact.codeChanged')}</p> : null}
      <div className="flex min-w-0 flex-col gap-0.5">
        {keysChanged && confirm.previousSafetyCode ? (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
            <span className="text-muted-foreground">{t('chat.sharePage.contact.previousCode')}</span>
            <SafetyCode code={confirm.previousSafetyCode} previous />
          </span>
        ) : null}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          {keysChanged ? <span className="text-muted-foreground">{t('chat.sharePage.contact.currentCode')}</span> : null}
          <SafetyCode code={confirm.safetyCode} />
          <CopyCodeButton code={confirm.safetyCode} />
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {button('compared', t('chat.sharePage.contact.codesMatch'), 'default')}
        <ScanCodeButton shown={confirm} disabled={busy !== null} onMatch={() => { void choose('compared'); }} />
        {keysChanged ? null : button('send-anyway', t('chat.sharePage.contact.sendAnyway'), 'outline')}
        {button('use-link', t('chat.sharePage.contact.useLink'), 'ghost')}
      </div>
    </div>
  );
}
