import React from 'react';
import { toast } from '@/components/ui';
import { isWebRuntime } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import { usePwaDetection } from '@/hooks/usePwaDetection';
import { useI18n } from '@/lib/i18n';
import { getDeferredSafeStorage, getSafeSessionStorage } from '@/stores/utils/safeStorage';
import { shouldShowPwaInstallToast } from '@/components/update/openCodeUpdateDedup';
import { useUIStore } from '@/stores/useUIStore';

type InstallPromptOutcome = 'accepted' | 'dismissed';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: InstallPromptOutcome }>;
};

const INSTALL_TOAST_SESSION_KEY = 'pwa-install-toast-shown';
const INSTALL_TOAST_DISMISSED_KEY = 'pwa-install-toast-dismissed';

export const usePwaInstallPrompt = (canShow: boolean) => {
  const { browserTab } = usePwaDetection();
  const { t } = useI18n();
  const tRef = React.useRef(t);
  const visibility = React.useRef<(visible: boolean) => void>(() => {});
  const canShowRef = React.useRef(canShow);

  React.useEffect(() => {
    tRef.current = t;
  }, [t]);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !isWebRuntime() || isCapacitorApp() || !browserTab) {
      return;
    }

    let deferredPrompt: BeforeInstallPromptEvent | null = null;
    let installToastId: string | number | null = null;
    let shownHere = false;

    const dismissInstallToast = () => {
      if (installToastId === null) {
        return;
      }
      const id = installToastId;
      installToastId = null;
      toast.dismiss(id);
    };

    const triggerInstall = async () => {
      if (!deferredPrompt) {
        return;
      }

      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      dismissInstallToast();

      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        toast.success(tRef.current('pwa.installPrompt.started'));
      }
    };

    const showInstallToast = () => {
      if (!deferredPrompt || !canShowRef.current) return;
      const localStorage = getDeferredSafeStorage();
      const sessionStorage = getSafeSessionStorage();
      const decision = shouldShowPwaInstallToast({
        dismissed: localStorage.getItem(INSTALL_TOAST_DISMISSED_KEY),
        sessionShown: shownHere ? null : sessionStorage.getItem(INSTALL_TOAST_SESSION_KEY),
        hasActiveToast: installToastId !== null,
      });
      if (!decision) {
        return;
      }

      sessionStorage.setItem(INSTALL_TOAST_SESSION_KEY, 'true');
      shownHere = true;

      installToastId = toast.info(tRef.current('pwa.installPrompt.description'), {
        duration: Infinity,
        onDismiss: ({ id }) => {
          if (id !== installToastId) return;
          installToastId = null;
          deferredPrompt = null;
          shownHere = false;
        },
        action: {
          label: tRef.current('pwa.installPrompt.action'),
          onClick: () => {
            void triggerInstall();
          },
        },
        cancel: {
          label: tRef.current('pwa.installPrompt.dismiss'),
          onClick: () => {
            getDeferredSafeStorage().setItem(INSTALL_TOAST_DISMISSED_KEY, 'true');
            deferredPrompt = null;
            dismissInstallToast();
          },
        },
      });
    };

    const onBeforeInstallPrompt = (event: Event) => {
      const installEvent = event as BeforeInstallPromptEvent;
      if (typeof installEvent.prompt !== 'function') return;
      installEvent.preventDefault();
      deferredPrompt = installEvent;
      showInstallToast();
    };

    const onAppInstalled = () => {
      deferredPrompt = null;
      dismissInstallToast();
      toast.success(tRef.current('pwa.installPrompt.installed'));
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    visibility.current = (visible) => {
      if (visible) showInstallToast();
      else dismissInstallToast();
    };

    return () => {
      dismissInstallToast();
      visibility.current = () => {};
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [browserTab]);

  React.useEffect(() => {
    canShowRef.current = canShow;
    visibility.current(canShow);
  }, [canShow]);
};

export const useBrowserPwaInstallPrompt = (ready: boolean) => {
  const settingsOpen = useUIStore((state) => state.isSettingsDialogOpen);
  usePwaInstallPrompt(ready && !settingsOpen);
};
