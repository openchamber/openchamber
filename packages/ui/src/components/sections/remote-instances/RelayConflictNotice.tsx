import React from 'react';
import { BusyButton } from '@/components/sections/BusyButton';
import { toast } from '@/components/ui';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Banner } from '@/components/ui/banner';
import { useI18n } from '@/lib/i18n';
import type { ClientAuthAPI } from '@/lib/api/types';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const STATUS_POLL_MS = 30_000;

export function RelayConflictNotice({ clientAuth }: { clientAuth: ClientAuthAPI }) {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const [conflict, setConflict] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const load = () => {
      clientAuth.getRelayHostStatus()
        .then((status) => { if (!cancelled) setConflict(status.identityConflict); })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, STATUS_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [clientAuth]);

  const separate = async () => {
    const isCurrent = captureRuntimeInstance();
    const confirmed = await confirm({
      title: t('settings.remoteInstances.clientAuth.relayConflict.confirmTitle'),
      message: t('settings.remoteInstances.clientAuth.relayConflict.confirmMessage', { action: t('settings.machines.devices.connectComputer') }),
      action: t('settings.remoteInstances.clientAuth.relayConflict.confirmAction'),
    });
    if (!confirmed || !isCurrent()) return;
    setBusy(true);
    try {
      const status = await clientAuth.resetRelayIdentity();
      if (!isCurrent()) return;
      setConflict(status.identityConflict);
      toast.success(t('settings.remoteInstances.clientAuth.relayConflict.toast.success'));
    } catch {
      if (isCurrent()) toast.error(t('settings.remoteInstances.clientAuth.relayConflict.toast.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {conflict ? (
        <Banner
          tone="warning"
          className="max-w-[40rem]"
          title={t('settings.remoteInstances.clientAuth.relayConflict.title')}
          action={(
            <BusyButton type="button" size="sm" variant="outline" busy={busy} onClick={separate}>
              {t('settings.remoteInstances.clientAuth.relayConflict.action')}
            </BusyButton>
          )}
        >
          {t('settings.remoteInstances.clientAuth.relayConflict.description')}
        </Banner>
      ) : null}
      {dialog}
    </>
  );
}
