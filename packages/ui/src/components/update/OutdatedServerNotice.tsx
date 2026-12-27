import React from 'react';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/banner';
import { StableLabel } from '@/components/ui/StableLabel';
import { Icon } from '@/components/icon/Icon';
import { UpdateDialog } from '@/components/ui/UpdateDialog';
import { ContainerUpdateNotice } from '@/components/update/ContainerUpdateNotice';
import type { UpdateInfo } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { getUpdateCheckErrorMessage } from '@/lib/updateCheckError';
import { checkConnectedServerForUpdates } from '@/stores/useUpdateStore';

type UpdateOffer =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'available'; info: UpdateInfo }
  | { kind: 'manual'; info: UpdateInfo | null; error: string | null };

export function OutdatedServerNotice({ version }: { version: string }) {
  const { t } = useI18n();
  const [offer, setOffer] = React.useState<UpdateOffer>({ kind: 'idle' });

  const checkServer = async () => {
    setOffer({ kind: 'checking' });
    try {
      const info = await checkConnectedServerForUpdates();
      setOffer(info.available && !info.installBlocked
        ? { kind: 'available', info }
        : { kind: 'manual', info, error: null });
    } catch (error) {
      setOffer({ kind: 'manual', info: null, error: error instanceof Error ? getUpdateCheckErrorMessage(error) : null });
    }
  };

  const manual = offer.kind === 'manual' ? offer : null;
  const manualCommand = manual?.info?.updateCommand || 'openchamber update';

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className="flex flex-col gap-2">
        <h1 className="typography-h1 text-foreground">{t('startup.serverOutdated.title')}</h1>
        <p className="typography-markdown text-muted-foreground">{t('startup.serverOutdated.description', { version })}</p>
      </div>
      <Button type="button" onClick={() => void checkServer()} disabled={offer.kind === 'checking'}>
        <Icon name={offer.kind === 'checking' ? 'loader' : 'download'} className={offer.kind === 'checking' ? 'size-4 motion-safe:animate-spin' : 'size-4'} />
        <StableLabel
          value={t(offer.kind === 'checking' ? 'startup.serverOutdated.checking' : 'onboarding.desktopRecovery.remoteIncompatible.updateServer')}
          variants={[t('startup.serverOutdated.checking'), t('onboarding.desktopRecovery.remoteIncompatible.updateServer')]}
        />
      </Button>
      {manual && (
        <div className="w-full space-y-2 text-start">
          {!manual.info?.available && (
            <p className="typography-meta text-[var(--error-text)]">{t('startup.serverOutdated.noUpdate')}</p>
          )}
          {manual.error && <p dir="auto" className="typography-meta text-muted-foreground">{manual.error}</p>}
          {manual.info?.installBlocked === 'opencode-version' ? (
            <Banner tone="warning">
              {t('updateDialog.openCodeTooOld', {
                version: manual.info.version || '',
                required: manual.info.requiredOpenCodeVersion || '',
                current: manual.info.openCodeVersion || '',
              })}
            </Banner>
          ) : manual.info?.installBlocked === 'desktop-host' ? (
            <p className="typography-meta text-muted-foreground">
              {t('updateDialog.desktopHostInstall', { version: manual.info.version || '' })}
            </p>
          ) : manual.info?.installBlocked === 'container' ? (
            <ContainerUpdateNotice info={manual.info} version={manual.info.version || ''} />
          ) : (
            <>
              <p className="typography-meta text-muted-foreground">{t('onboarding.desktopRecovery.remoteIncompatible.manualUpdate')}</p>
              <code dir="ltr" className="oc-tile block select-text rounded-md px-3 py-2 font-mono text-sm text-foreground">{manualCommand}</code>
            </>
          )}
        </div>
      )}
      <UpdateDialog
        open={offer.kind === 'available'}
        onOpenChange={(open) => {
          if (!open) setOffer({ kind: 'idle' });
        }}
        info={offer.kind === 'available' ? offer.info : null}
        downloading={false}
        downloaded={false}
        progress={null}
        error={null}
        onDownload={() => {}}
        onRestart={() => {}}
        runtimeType="web"
      />
    </div>
  );
}
