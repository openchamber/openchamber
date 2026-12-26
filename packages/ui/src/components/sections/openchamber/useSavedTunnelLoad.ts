import React from 'react';

export const requireOkTunnelStatus = (response: Response): Response => {
  if (!response.ok) {
    throw new Error('Tunnel status request failed');
  }
  return response;
};

export const useSavedTunnelLoad = (load: (signal: AbortSignal) => Promise<boolean>) => {
  const [hasLoaded, setHasLoaded] = React.useState(false);
  const [isReloading, setIsReloading] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then((loaded) => {
      if (controller.signal.aborted) return;
      if (loaded) setHasLoaded(true);
      setIsReloading(false);
    });
    return () => controller.abort();
  }, [load, attempt]);

  const reload = React.useCallback(() => {
    setIsReloading(true);
    setAttempt((current) => current + 1);
  }, []);

  const reloadIfUnread = React.useCallback(() => {
    if (!hasLoaded) reload();
  }, [hasLoaded, reload]);

  return { hasLoaded, isReloading, reload, reloadIfUnread };
};
