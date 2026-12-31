import React from 'react';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/components/ui';
import { Icon } from "@/components/icon/Icon";
import { copyTextToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/utils';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { isDesktopLocalOriginActive, isDesktopShell, openDesktopPath, openDesktopProjectInApp } from '@/lib/desktop';
import { isDesktopSshRuntimeActive, openDesktopProjectInAppOverSsh, type SshEditorOpenResult } from '@/lib/desktopSsh';
import { DEFAULT_OPEN_IN_APP_ID, OPEN_IN_APPS, OPEN_IN_SSH_APP_IDS, openAndRememberApp } from '@/lib/openInApps';
import { useOpenInAppsStore, type OpenInAppOption } from '@/stores/useOpenInAppsStore';
import { useI18n } from '@/lib/i18n';
import { traitsOf } from '@/lib/locations/traits';

type OpenInAppButtonProps = {
  directory: string;
  buttonClassName: string;
};

const OpenInAppButtonComponent = ({ directory, buttonClassName }: OpenInAppButtonProps) => {
  const { t } = useI18n();
  const selectedAppId = useOpenInAppsStore((state) => state.selectedAppId);
  const availableApps = useOpenInAppsStore((state) => state.availableApps);
  const isCacheStale = useOpenInAppsStore((state) => state.isCacheStale);
  const isScanning = useOpenInAppsStore((state) => state.isScanning);
  const blink = useWaitingBlink(isScanning);
  const initialize = useOpenInAppsStore((state) => state.initialize);
  const loadInstalledApps = useOpenInAppsStore((state) => state.loadInstalledApps);
  const selectApp = useOpenInAppsStore((state) => state.selectApp);

  React.useEffect(() => {
    initialize();
  }, [initialize]);

  const isDesktopLocal = isDesktopShell() && isDesktopLocalOriginActive();
  const isDesktopSsh = !isDesktopLocal && isDesktopSshRuntimeActive();
  const apps = React.useMemo(
    () => (isDesktopSsh ? availableApps.filter((app) => OPEN_IN_SSH_APP_IDS.has(app.id)) : availableApps),
    [availableApps, isDesktopSsh],
  );

  const selectedApp = React.useMemo(() => {
    return apps.find((app) => app.id === selectedAppId)
      ?? apps.find((app) => app.id === DEFAULT_OPEN_IN_APP_ID)
      ?? apps[0]
      ?? OPEN_IN_APPS[0];
  }, [apps, selectedAppId]);

  if ((!isDesktopLocal && !isDesktopSsh) || !directory || traitsOf(directory).foreignDisk || apps.length === 0) {
    return null;
  }

  const reportSshOpen = (app: OpenInAppOption, result: SshEditorOpenResult) => {
    if (result.opened) return;
    switch (result.reason) {
      case 'launch-failed':
        toast.error(t('openInApp.toast.sshOpenFailed', { app: app.label }));
        return;
      case 'instance-changed':
        toast.error(t('openInApp.toast.sshInstanceChanged', { app: app.label }));
        return;
      case 'settings-mismatch':
        toast.error(t('openInApp.toast.sshSettingsMismatch', { app: app.label, settings: result.settings.join(', ') }));
        return;
      case 'unresolved':
        toast.error(t('openInApp.toast.sshUnresolved', { app: app.label }));
        return;
      case 'unsupported':
        toast.error(t('openInApp.toast.sshUnsupported', { app: app.label }));
    }
  };

  const handleOpen = async (app: OpenInAppOption) => {
    if (isDesktopSsh) {
      reportSshOpen(app, await openDesktopProjectInAppOverSsh(directory, app.id));
      return;
    }
    const opened = await openDesktopProjectInApp(directory, app.id, app.appName);
    if (!opened) {
      await openDesktopPath(directory, app.appName);
    }
  };

  const handleSelect = async (app: OpenInAppOption) => {
    await openAndRememberApp(() => handleOpen(app), () => selectApp(app.id));
  };

  const handleCopyPath = async () => {
    const text = directory;
    const result = await copyTextToClipboard(text);
    if (!result.ok) {
      return;
    }
    toast.success(t('openInApp.toast.pathCopied'));
  };

  return (
    <ContextMenu>
      <Tooltip>
        <ContextMenuTrigger render={<div className="inline-flex" />}>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => void handleOpen(selectedApp)}
              className={cn(buttonClassName, blink)}
              aria-label={t('openInApp.actions.openInAria', { app: selectedApp.label })}
            >
              <Icon name={selectedApp.icon} className="size-4" />
            </button>
          </TooltipTrigger>
        </ContextMenuTrigger>
        <TooltipContent side="bottom">{t('openInApp.actions.openInAria', { app: selectedApp.label })}</TooltipContent>
      </Tooltip>
      <ContextMenuContent className="w-56 max-h-[min(70vh,var(--available-height))] overflow-y-auto">
        <ContextMenuItem className="flex items-center gap-2" onClick={() => void handleCopyPath()}>
          <Icon name="file-copy" className="h-4 w-4" />
          <span className="typography-ui-label text-foreground">{t('openInApp.actions.copyPath')}</span>
        </ContextMenuItem>
        <ContextMenuSeparator />
        {apps.map((app) => (
          <ContextMenuItem
            key={app.id}
            className="flex items-center gap-2"
            onClick={() => void handleSelect(app)}
          >
            <Icon name={app.icon} className="h-4 w-4" />
            <span className="typography-ui-label text-foreground">{app.label}</span>
            {selectedApp.id === app.id ? (
              <Icon name="check" className="ms-auto h-4 w-4 text-foreground" />
            ) : null}
          </ContextMenuItem>
        ))}
        {isCacheStale ? (
          <ContextMenuItem
            className="flex items-center gap-2"
            onClick={() => void loadInstalledApps(true)}
          >
            <Icon name="refresh" className="h-4 w-4" />
            <span className="typography-ui-label text-foreground">{t('openInApp.actions.refreshApps')}</span>
          </ContextMenuItem>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
};

export const OpenInAppButton = React.memo(OpenInAppButtonComponent);
