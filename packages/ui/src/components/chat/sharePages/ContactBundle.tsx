import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import {
  chooseSharePageContact,
  chooseSharePageContactBundle,
  isSafetyCodeChanged,
  isSharingTurnedOff,
  type SharePageGroup,
  type ShareContactAction,
  type ShareContactConfirm,
} from '@/lib/share-pages/api';

import { CopyCodeButton, SafetyCode, ScanCodeButton } from './ContactChoice';
import { contactAnchorId, type BundledPage } from './contactBundleRole';

const pageKey = (page: Pick<BundledPage, 'callId' | 'recipientId'>) => `${page.callId}\n${page.recipientId}`;

export function ContactBundleChoice({ sessionId, callId, label, confirm, pages, onGroup, reload, onTurnedOff }: {
  sessionId: string;
  callId: string;
  label: string;
  confirm: ShareContactConfirm;
  pages: BundledPage[];
  onGroup: (group: SharePageGroup) => void;
  reload: () => void | Promise<void>;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [skipped, setSkipped] = React.useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = React.useState<ShareContactAction | null>(null);
  const [codeChanged, setCodeChanged] = React.useState(false);
  const checked = pages.filter((page) => !skipped.has(pageKey(page)));
  const [leader] = pages;

  const applyOwn = (group: SharePageGroup | undefined) => { if (group) onGroup(group); };

  const choose = async (action: ShareContactAction) => {
    const [first, ...rest] = checked;
    if (!first) return;
    setBusy(action);
    try {
      if (action === 'use-link') {
        for (const page of checked) {
          const group = await chooseSharePageContact(sessionId, page.callId, page.recipientId, 'use-link', null);
          if (page.callId === callId) applyOwn(group);
        }
      } else {
        const results = await chooseSharePageContactBundle(sessionId, [first, ...rest], action, confirm);
        applyOwn(results.find((result) => result.callId === callId)?.page);
      }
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

  const button = (action: ShareContactAction, text: string, variant: 'default' | 'outline' | 'ghost') => (
    <Button type="button" size="sm" variant={variant} disabled={busy !== null || checked.length === 0} onClick={() => { void choose(action); }}>
      {busy === action ? <Spinner className="size-3.5" aria-hidden /> : null}
      {text}
    </Button>
  );

  return (
    <div id={leader ? contactAnchorId(leader) : undefined} className="mt-1.5 flex flex-col gap-2 rounded-lg bg-[var(--status-warning-background)] px-2.5 py-2 text-[0.8125rem]">
      <p dir="auto" className="text-foreground oc-ui-start-align">{t('chat.sharePage.contact.bundleTitle', { label })}</p>
      <ul className="flex flex-col gap-1">
        {pages.map((page) => {
          const key = pageKey(page);
          const title = page.title || t('chat.htmlRender.untitled');
          return (
            <li key={key} className="flex min-w-0 items-center gap-2">
              <Checkbox
                checked={!skipped.has(key)}
                disabled={busy !== null}
                ariaLabel={title}
                onChange={(next) => setSkipped((current) => {
                  const updated = new Set(current);
                  if (next) updated.delete(key);
                  else updated.add(key);
                  return updated;
                })}
              />
              <span dir="auto" className="min-w-0 truncate text-foreground oc-ui-start-align" title={title}>{title}</span>
            </li>
          );
        })}
      </ul>
      {codeChanged ? <p className="text-[var(--status-warning)]">{t('chat.sharePage.contact.codeChanged')}</p> : null}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2">
        <SafetyCode code={confirm.safetyCode} />
        <CopyCodeButton code={confirm.safetyCode} />
      </span>
      <div className="flex flex-wrap gap-1.5">
        {button('compared', t('chat.sharePage.contact.codesMatch'), 'default')}
        <ScanCodeButton shown={confirm} disabled={busy !== null || checked.length === 0} onMatch={() => { void choose('compared'); }} />
        {button('send-anyway', t('chat.sharePage.contact.sendAnyway'), 'outline')}
        {button('use-link', t('chat.sharePage.contact.useLink'), 'ghost')}
      </div>
    </div>
  );
}

export function WaitingOnBundle({ leader }: { leader: BundledPage }) {
  const { t } = useI18n();
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      className="mt-1 w-fit px-0 text-[var(--status-warning)] pointer-coarse:h-9"
      onClick={() => document.getElementById(contactAnchorId(leader))?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
    >
      <Icon name="arrow-up" className="size-3.5" />
      {t('chat.sharePage.contact.waitingOnBundle')}
    </Button>
  );
}
