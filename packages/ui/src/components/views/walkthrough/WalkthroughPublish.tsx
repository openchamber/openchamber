import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon/Icon';
import { useCopyConfirmation } from '@/components/chat/useCopyConfirmation';
import { SettingsChipGroup } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { copyTextToClipboard } from '@/lib/clipboard';
import { getIntlLocale, useI18n, type I18nKey } from '@/lib/i18n';
import { publicationRequest as request, type WalkthroughLink as Link } from '@/lib/walkthrough/publication';
import { walkthroughExportFile } from '@/lib/walkthrough/export';
import type { WalkthroughResult } from '@/lib/walkthrough/types';

type Access = 'pin' | 'public';
type Snapshot = { result: WalkthroughResult; outdated: boolean; scope: string; current: () => boolean };

export function PublishDialog({ snapshot, close }: { snapshot: Snapshot; close: () => void }) {
  const { t, locale } = useI18n();
  const intl = getIntlLocale(locale);
  const [link, setLink] = useState<Link | null>();
  const [access, setAccess] = useState<Access>('pin');
  const [hours, setHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<I18nKey>();
  const [reload, setReload] = useState(0);
  const { copied, confirm: copiedValue } = useCopyConfirmation();
  useEffect(() => {
    let active = true;
    setError(undefined);
    void request(snapshot, { action: 'read' }).then(value => {
      if (active) setLink(value);
    }).catch(reason => {
      if (active) setError(reason.message === '403' ? 'chat.sharePage.turnedOff' : 'chat.sharePage.loadFailed');
    });
    return () => { active = false; };
  }, [snapshot, reload]);

  const act = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (confirm && link) {
        await request(snapshot, { action: 'revoke', id: link.id });
        setLink(null);
        setAccess('pin');
        setConfirm(false);
        toast.success(t('chat.sharePage.status.cancelled'));
      } else {
        const file = await walkthroughExportFile(snapshot.result, 'html', t, snapshot.outdated);
        if (!file) throw new Error();
        const next = await request(snapshot, {
          ...(link ? { action: 'update', id: link.id } : { action: 'create', access, hours: Number(hours) }),
          title: snapshot.result.walkthrough?.title, html: await file.text(),
        });
        setLink(next);
        if (link) toast.success(t('walkthrough.published'));
      }
    } catch (reason) {
      const status = reason instanceof Error ? reason.message : '';
      if (status === '409') {
        setLink(undefined);
        setConfirm(false);
        setReload(n => n + 1);
      }
      setError(status === '403' ? 'chat.sharePage.turnedOff' : status === '413' ? 'walkthrough.publishSize'
        : confirm ? 'chat.sharePage.cancelFailed' : 'walkthrough.publishFailed');
    } finally {
      setBusy(false);
    }
  };
  const copy = async (value: string) => {
    if ((await copyTextToClipboard(value)).ok) copiedValue(value);
    else toast.error(t('chat.sharePage.copyFailed'));
  };
  const mode = link?.access ?? access;
  const expiry = link && new Date(link.expiresAt).toLocaleString(intl, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{t('walkthrough.publish')}</DialogTitle>
          <DialogDescription className="break-words">{link?.title ?? snapshot.result.walkthrough?.title}</DialogDescription>
        </DialogHeader>
        {link === undefined ? (!error && <p role="status">{t('chat.sharePage.loading')}</p>) : confirm ? (
          <p className="typography-ui-label">{t('walkthrough.revokeConfirm')}</p>
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            {!link && (
              <SettingsChipGroup<Access> value={access} onChange={setAccess} aria-label={t('walkthrough.access')}
                options={(['pin', 'public'] as const).map(value => ({ value, label: t(`walkthrough.${value}`), disabled: busy }))} />
            )}
            <p className="typography-ui-label">{t(mode === 'pin' ? 'walkthrough.pinHint' : 'walkthrough.publicHint')}</p>
            {link ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => void copy(link.url)}>
                    <Icon name={copied === link.url ? 'check' : 'link'} />{t('chat.sharePage.copyLink')}
                  </Button>
                  {link.pin && <Button size="sm" variant="outline" onClick={() => void copy(link.pin ?? '')}>
                    <Icon name={copied === link.pin ? 'check' : 'key'} />{t('chat.sharePage.copyPin')}
                    <span dir="ltr" className="font-mono">{link.pin}</span>
                  </Button>}
                </div>
                <span className="typography-meta text-muted-foreground">{link.locked
                  ? t('chat.sharePage.status.locked') : t('chat.sharePage.expires', { time: expiry ?? '' })}</span>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="typography-ui-label">{t('walkthrough.lifetime')}</span>
                <SettingsChipGroup value={hours} onChange={setHours} aria-label={t('walkthrough.lifetime')}
                  options={['1', '24', '168'].map(value => ({
                    value, disabled: busy,
                    label: new Intl.NumberFormat(intl, { style: 'unit', unit: value === '1' ? 'hour' : 'day', unitDisplay: 'long' }).format(value === '168' ? 7 : 1),
                  }))} />
              </div>
            )}
          </div>
        )}
        {error && <p className="typography-ui-label text-destructive" role="alert">{t(error)}</p>}
        <DialogFooter>
          {link === undefined ? error && <Button onClick={() => setReload(n => n + 1)}>{t('chat.sharePage.retry')}</Button> : (
            <>
              {link && <Button variant="ghost" disabled={busy} onClick={() => { setConfirm(!confirm); setError(undefined); }}>
                {t(confirm ? 'chat.sharePage.cancelConfirm.keep' : 'chat.sharePage.cancel')}
              </Button>}
              {(!link?.locked || confirm) && <Button variant={confirm ? 'destructive' : 'default'} disabled={busy} onClick={() => void act()}>
                {busy ? t('common.loading') : t(confirm ? 'chat.sharePage.cancel' : link ? 'walkthrough.updateLink' : 'walkthrough.publish')}
              </Button>}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
