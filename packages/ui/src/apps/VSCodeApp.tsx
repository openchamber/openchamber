import React from 'react';
import { FireworksProvider } from '@/contexts/FireworksContext';
import { RuntimeAPIProvider } from '@/contexts/RuntimeAPIProvider';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { ConfigUpdateOverlay } from '@/components/ui/ConfigUpdateOverlay';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { OpenCodeUpdateToast } from '@/components/update/OpenCodeUpdateToast';
import { AppLinkConfirmDialog } from '@/components/chat/AppLinkConfirmDialog';
import { SnippetQuickCreateDialog } from '@/components/snippets/SnippetQuickCreateDialog';
import { GlobalQuestionDialogs } from '@/components/layout/GlobalQuestionDialogs';
import { OpenCodeTrustDialog } from '@/components/projects/OpenCodeTrustDialog';
import { VSCodeTrustReviewListener } from './VSCodeTrustReviewListener';
import { VSCodeLayout } from '@/components/layout/VSCodeLayout';
import { useEnterprisePolicySync } from '@/hooks/useEnterprisePolicySync';
import { usePushVisibilityBeacon } from '@/hooks/usePushVisibilityBeacon';
import { useGlobalSessionsPolling } from '@/hooks/useGlobalSessionsPolling';
import { useRouter } from '@/hooks/useRouter';
import { useWindowTitle } from '@/hooks/useWindowTitle';
import { useOpenSessionEvent } from '@/hooks/useOpenSessionEvent';
import { useRootScrollLock } from '@/hooks/useRootScrollLock';
import { useSettingsKeyboardShortcuts } from '@/hooks/useSettingsKeyboardShortcuts';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { useDeviceInfo } from '@/lib/device';
import { getVSCodeBootstrapConfig } from '@/lib/vscodeBootstrap';
import { useConfigStore } from '@/stores/useConfigStore';
import { toast } from '@/components/ui';
import { opencodeClient } from '@/lib/opencode/client';
import type { RuntimeAPIs } from '@/lib/api/types';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatWidthAttribute } from '@/hooks/useChatWidthAttribute';
import { onHostSurfaceSeen } from '@/lib/surfaceAttention';
import { markSessionViewed } from '@/sync/notification-reads';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { setSessionOpener } from '@/sync/session-navigation';
import { SyncProvider } from '@/sync/sync-context';
import { SyncAppEffects } from './AppEffects';
import { useAppFontEffects } from './useAppFontEffects';
import { connectVSCodeSettingsNavigation } from './vscodeSettingsNavigation';

const loadSettingsView = () => import('@/components/views/SettingsView').then((module) => module.SettingsView);

function VSCodeSettings() {
  const apis = useRuntimeAPIs();
  const { screenWidth } = useDeviceInfo();
  useSettingsKeyboardShortcuts();
  const close = React.useCallback(() => {
    void apis.vscode?.executeCommand('openchamber.closeSettings').catch((error: Error) => {
      toast.error(error.message);
    });
  }, [apis.vscode]);
  const SettingsView = useOnDemandComponent(true, loadSettingsView, close);

  React.useEffect(() => {
    useUIStore.getState().setSettingsDialogOpen(true);
    void useConfigStore.getState().loadSessionDefaults();
    const unsubscribe = useUIStore.subscribe((state, previous) => {
      if (!state.isSettingsDialogOpen && previous.isSettingsDialogOpen) close();
    });
    void apis.vscode?.executeCommand('openchamber.settingsReady').catch((error: Error) => {
      toast.error(error.message);
    });
    setSessionOpener((sessionId) => {
      void apis.vscode?.executeCommand('openchamber.internal.openSession', sessionId).catch((error: Error) => {
        toast.error(error.message);
      });
    });
    return () => {
      unsubscribe();
      setSessionOpener(null);
    };
  }, [apis.vscode, close]);

  return SettingsView ? <SettingsView onClose={close} forceMobile={screenWidth < 550} isWindowed /> : null;
}

type VSCodeAppProps = {
  apis: RuntimeAPIs;
};

export function VSCodeApp({ apis }: VSCodeAppProps) {
  const isSettingsPanel = getVSCodeBootstrapConfig()?.panelType === 'settings';
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const error = useSessionUIStore((state) => state.error);
  const clearError = useSessionUIStore((state) => state.clearError);
  const refreshSourceControlAuth = useSourceControlAuthStore((state) => state.refreshAll);
  const refreshSourceControlProviders = useSourceControlProviderRegistry((state) => state.refresh);

  React.useEffect(() => {
    registerRuntimeAPIs(apis);
    return () => registerRuntimeAPIs(null);
  }, [apis]);

  useAppFontEffects();
  usePushVisibilityBeacon({ enabled: true });
  useWindowTitle();
  useOpenSessionEvent();
  useRootScrollLock();
  useRouter();
  useGlobalSessionsPolling(!isSettingsPanel);
  useEnterprisePolicySync();

  React.useEffect(() => {
    if (isSettingsPanel || !apis.vscode) return;
    return connectVSCodeSettingsNavigation(apis.vscode, (error) => {
      toast.error(error.message);
    });
  }, [apis.vscode, isSettingsPanel]);

  React.useEffect(() => {
    if (isSettingsPanel) return;
    return onHostSurfaceSeen(() => {
      const sessionId = useSessionUIStore.getState().currentSessionId;
      if (sessionId) markSessionViewed(sessionId);
    });
  }, [isSettingsPanel]);

  useChatWidthAttribute();

  React.useEffect(() => {
    void refreshSourceControlProviders(apis.sourceControl);
    void refreshSourceControlAuth(apis.sourceControl, { force: true });
  }, [apis.sourceControl, refreshSourceControlAuth, refreshSourceControlProviders]);

  React.useEffect(() => {
    if (!error) {
      return;
    }

    const timeout = window.setTimeout(() => clearError(), 5000);
    return () => window.clearTimeout(timeout);
  }, [clearError, error]);

  return (
    <ErrorBoundary>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory={isSettingsPanel ? '' : currentDirectory || ''}>
        <RuntimeAPIProvider apis={apis}>
          <FireworksProvider>
            <TooltipProvider delayDuration={300} skipDelayDuration={150}>
              <div className="h-full text-foreground bg-background">
                {isSettingsPanel ? <VSCodeSettings /> : (
                  <>
                    <SyncAppEffects backgroundWorkEnabled />
                    <VSCodeLayout />
                    <VSCodeTrustReviewListener />
                  </>
                )}
                <AppLinkConfirmDialog />
                <SnippetQuickCreateDialog />
                <GlobalQuestionDialogs />
                <OpenCodeTrustDialog />
                <OpenCodeUpdateToast />
                <Toaster position="top-center" />
                <ConfigUpdateOverlay />
              </div>
            </TooltipProvider>
          </FireworksProvider>
        </RuntimeAPIProvider>
      </SyncProvider>
    </ErrorBoundary>
  );
}
