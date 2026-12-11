import React from 'react';
import { BrowserPane } from '@/components/browser/BrowserPane';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { usePreviewFramesIsolated } from '@/hooks/usePreviewFramesIsolated';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { isDraftSpaceWithoutFolder, panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { SpacePreparing } from '@/components/session/spaces/SpacePreparing';
import { useI18n } from '@/lib/i18n';

export const MobileBrowserSurface: React.FC<{
  visible: boolean;
  registerBackHandler: (handler: (() => boolean) | null) => void;
}> = ({ visible, registerBackHandler }) => {
  const { t } = useI18n();
  const ownDirectory = useEffectiveDirectory();
  const draftSpace = useDraftRemoteTarget();
  const siteDirectory = panelContentDirectory(draftSpace, ownDirectory);
  const isolated = usePreviewFramesIsolated();
  if (isolated === null) return null;
  if (!isolated) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center typography-micro text-muted-foreground">
        {t('contextPanel.browser.unsafeWebView')}
      </div>
    );
  }
  if (isDraftSpaceWithoutFolder(draftSpace)) return <SpacePreparing />;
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
