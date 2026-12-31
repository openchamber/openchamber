import React from 'react';

import { toast } from '@/components/ui/toast';
import { claimDesktopInstallFailureNotice, listenDesktopTransfer, listenDesktopUpdateDownloaded } from '@/lib/desktop-auto-update';
import { formatMessage, useI18nStore } from '@/lib/i18n/store';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useUpdateStore } from '@/stores/useUpdateStore';

const INSTALL_FAILURE_TOAST_MS = 15_000;
const RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 10_000;

export function useUpdatePolling() {
  const checkForUpdates = useUpdateStore((state) => state.checkForUpdates);
  const markDownloaded = useUpdateStore((state) => state.markDownloaded);
  const installFailure = useUpdateStore((state) => state.installFailure);
  const installFailureId = useUpdateStore((state) => state.installFailureId);
  const checkForUpdatesRef = React.useRef(checkForUpdates);
  const announcedRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    checkForUpdatesRef.current = checkForUpdates;
  }, [checkForUpdates]);

  React.useEffect(() => {
    if (!installFailure || !installFailureId) return;
    let disposed = false;
    let claiming = false;
    let delay = RETRY_DELAY_MS;
    let cancelPending: (() => void) | null = null;
    const stop = () => {
      cancelPending?.();
      cancelPending = null;
    };
    const announce = () => {
      stop();
      if (announcedRef.current === installFailureId || claiming) return;
      if (document.visibilityState !== 'visible' || !document.hasFocus()) {
        cancelPending = afterDelay(delay, announce);
        delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS);
        return;
      }
      claiming = true;
      void claimDesktopInstallFailureNotice(installFailureId).then((claimed) => {
        claiming = false;
        if (disposed) return;
        announcedRef.current = installFailureId;
        if (!claimed) return;
        const { info } = useUpdateStore.getState();
        toast.error(
          formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.installFailed', { version: info?.currentVersion ?? '' }),
          { description: installFailure, duration: INSTALL_FAILURE_TOAST_MS },
        );
      });
    };
    announce();
    document.addEventListener('visibilitychange', announce);
    window.addEventListener('focus', announce);
    return () => {
      disposed = true;
      stop();
      document.removeEventListener('visibilitychange', announce);
      window.removeEventListener('focus', announce);
    };
  }, [installFailure, installFailureId]);

  React.useEffect(() => {
    let disposed = false;
    const transferCleanup = listenDesktopTransfer((event) => {
      if (!disposed) useUpdateStore.getState().applyTransfer(event);
    });
    let cleanup: (() => void) | null = null;
    void listenDesktopUpdateDownloaded((version) => {
      if (!disposed) markDownloaded(version);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else cleanup = unlisten;
    });
    return () => {
      disposed = true;
      void transferCleanup.then((stop) => stop());
      cleanup?.();
    };
  }, [markDownloaded]);

  React.useEffect(() => {
    const initialDelayMs = 3000;
    const defaultIntervalMs = 60 * 60 * 1000;
    const minIntervalMs = 5 * 60 * 1000;
    const maxIntervalMs = 24 * 60 * 60 * 1000;
    let disposed = false;
    let timer: number | null = null;

    const clampIntervalMs = (seconds: number): number => {
      const ms = Math.round(seconds * 1000);
      return Math.max(minIntervalMs, Math.min(maxIntervalMs, ms));
    };

    const scheduleNext = (delayMs: number) => {
      if (disposed) return;
      timer = window.setTimeout(async () => {
        const suggestedSec = await checkForUpdatesRef.current();
        const nextDelay = typeof suggestedSec === 'number' && Number.isFinite(suggestedSec)
          ? clampIntervalMs(suggestedSec)
          : defaultIntervalMs;
        scheduleNext(nextDelay);
      }, delayMs);
    };

    scheduleNext(initialDelayMs);

    return () => {
      disposed = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, []);
}
