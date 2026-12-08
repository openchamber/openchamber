import React from 'react';
import { BrowserPane } from '@/components/browser/BrowserPane';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { SpacePreparing } from '@/components/session/spaces/SpacePreparing';
import { previewFramesIsolated } from '@/lib/browser/mobileDevTunnel';
import { isCapacitorApp } from '@/lib/platform';
import { useI18n } from '@/lib/i18n';

export const MobileBrowserSurface: React.FC<{
  visible: boolean;
  registerBackHandler: (handler: (() => boolean) | null) => void;
}> = ({ visible, registerBackHandler }) => {
  const { t } = useI18n();
  const ownDirectory = useEffectiveDirectory();
  const draftSpace = useDraftRemoteTarget();
  const siteDirectory = panelContentDirectory(draftSpace, ownDirectory);
  const [isolated, setIsolated] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!isCapacitorApp()) {
      setIsolated(true);
      return;
    }
    let cancelled = false;
    void previewFramesIsolated().then((value) => {
      if (!cancelled) setIsolated(value);
    });
    return () => { cancelled = true; };
  }, []);
  if (isolated === null) return null;
  if (!isolated) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center typography-micro text-muted-foreground">
        {t('contextPanel.browser.unsafeWebView')}
      </div>
    );
  }
  if (draftSpace?.kind === 'preparing') return <SpacePreparing />;
  return (
    <BrowserPane
      key={siteDirectory ?? ''}
      initialUrl=""
      directory={ownDirectory ?? ''}
      siteDirectory={siteDirectory ?? ''}
      tabID="mobile-preview"
      ownerSessionId={null}
      showHome
      registerBackHandler={registerBackHandler}
      visible={visible}
    />
  );
};
