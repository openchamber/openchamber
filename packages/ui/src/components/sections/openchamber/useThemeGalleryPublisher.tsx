import React from 'react';
import { BusyButton } from '@/components/sections/BusyButton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getSourceControlAuthKey, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAbortOnUnmount } from '@/hooks/useAbortOnUnmount';
import { useManagedByText } from '@/hooks/useManagedByText';
import { isDesktopShell } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { createGalleryHandoff, GalleryHandoffError, type GalleryHandoff, type GalleryHandoffErrorCode } from '@/lib/theme/galleryHandoff';
import { openExternalUrl } from '@/lib/url';

type PublishError = GalleryHandoffErrorCode | 'expired' | 'open';

interface PublishRequest {
  themeId: string;
  name: string;
  nickname: string;
  handoff: GalleryHandoff | null;
  error: PublishError | null;
}

export function useThemeGalleryPublisher() {
  const { t } = useI18n();
  const managedBy = useManagedByText();
  const [request, setRequest] = React.useState<PublishRequest | null>(null);
  const [sending, setSending] = React.useState(false);
  const transfer = useAbortOnUnmount();

  const close = () => {
    transfer.current?.abort();
    transfer.current = null;
    setSending(false);
    setRequest(null);
  };

  const send = async (target: PublishRequest) => {
    const controller = new AbortController();
    transfer.current?.abort();
    transfer.current = controller;
    setSending(true);
    setRequest({ ...target, handoff: null, error: null });
    try {
      const draft = await createGalleryHandoff(target.themeId, controller.signal);
      const handoff = { ...draft, secretUrl: `${draft.secretUrl}&nickname=${encodeURIComponent(target.nickname.trim())}` };
      if (isDesktopShell()) {
        const opened = await openExternalUrl(handoff.secretUrl);
        if (controller.signal.aborted) return;
        setRequest(opened ? null : { ...target, handoff, error: 'open' });
        return;
      }
      if (!controller.signal.aborted) setRequest({ ...target, handoff, error: null });
    } catch (error) {
      if (controller.signal.aborted) return;
      setRequest({ ...target, handoff: null, error: error instanceof GalleryHandoffError ? error.code : 'upload' });
    } finally {
      if (transfer.current === controller) {
        transfer.current = null;
        setSending(false);
      }
    }
  };

  const open = async (target: PublishRequest, handoff: GalleryHandoff) => {
    if (Date.now() >= handoff.expiresAt) {
      setRequest({ ...target, handoff: null, error: 'expired' });
      return;
    }
    const opened = await openExternalUrl(handoff.secretUrl);
    setRequest((current) => {
      if (current?.handoff !== handoff) return current;
      return opened ? null : { ...current, error: 'open' };
    });
  };

  const errorText = (code: PublishError): string => {
    switch (code) {
      case 'policy': return managedBy;
      case 'connection': return t('settings.themePackage.publish.error.connection');
      case 'insecure': return t('settings.themePackage.publish.error.insecure');
      case 'read': return t('settings.themePackage.publish.error.read');
      case 'size': return t('settings.themePackage.publish.error.size');
      case 'busy': return t('settings.themePackage.publish.error.busy');
      case 'expired': return t('settings.themePackage.publish.error.expired');
      case 'open': return t('settings.themePackage.publish.error.open');
      case 'upload': return t('settings.themePackage.publish.error.upload');
    }
  };

  const handoff = request?.handoff ?? null;
  const dialog = (
    <Dialog open={request !== null} onOpenChange={(isOpen) => { if (!isOpen) close(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {handoff ? t('settings.themePackage.publish.readyTitle') : t('settings.themePackage.publish.title', { name: request?.name ?? '' })}
          </DialogTitle>
          <DialogDescription>
            {t(handoff ? 'settings.themePackage.publish.readyDescription' : 'settings.themePackage.publish.description')}
          </DialogDescription>
        </DialogHeader>
        {request && !handoff ? (
          <label className="flex flex-col gap-1 typography-ui-label">
            {t('settings.themePackage.publish.nickname')}
            <Input autoComplete="nickname" dir="auto" maxLength={40} required disabled={sending}
              value={request.nickname} onChange={(event) => setRequest({ ...request, nickname: event.target.value })} />
          </label>
        ) : null}
        {request?.error ? <p role="alert" className="typography-ui-label text-[var(--status-error)]">{errorText(request.error)}</p> : null}
        <DialogFooter>
          <Button variant="ghost" autoFocus onClick={close}>{t('dialog.common.actions.cancel')}</Button>
          {request && handoff ? (
            <Button onClick={() => void open(request, handoff)}>{t('settings.themePackage.publish.open')}</Button>
          ) : (
            <BusyButton busy={sending} pending={sending} disabled={!request?.nickname.trim()} onClick={() => { if (request) void send(request); }}>
              {t('settings.themePackage.publish.send')}
            </BusyButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const publish = (themeId: string, name: string) => {
    const key = getSourceControlAuthKey({ provider: 'github', instance: 'github.com' });
    const status = useSourceControlAuthStore.getState().entries[key]?.status;
    const nickname = status?.connected ? status.user.username : '';
    setRequest({ themeId, name, nickname, handoff: null, error: null });
  };

  return { publish, dialog };
}
