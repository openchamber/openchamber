import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/icon/Icon';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import {
  fetchDevServers,
  groupDevServersByFolder,
  mergeDevServerCandidates,
  placeDevServerCandidates,
  type DevServerDiscovery,
  type WorkFolder,
} from '@/lib/browser/devServers';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { clearAnnouncedDevServers, useAnnouncedDevServers } from '@/lib/browser/announcedServers';
import { browserUrlLabel, isLoopbackUrl } from '@/lib/browser/url';
import { runningProjectActionPreviewUrls, useTerminalStore } from '@/stores/useTerminalStore';
import { isPreviewUnreachableFromHere, isRemoteWebLoopbackUrl, tunnelsInThisBrowser } from '@/lib/browser/devTunnel';
import { spaceIdOfLocation } from '@/lib/locations/location';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { useSpaceMarkLabel } from '@/lib/spaces/space-mark';
import { useSpaceDirectoryStopped } from '@/lib/spaces/spaces-store';
import { hideDevServerPort, showHiddenDevServerPorts, useHiddenDevServerPorts } from '@/lib/browser/hiddenDevServers';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';


const pathLabel = (url: string): string => {
  try {
    const path = new URL(url).pathname;
    return path === '/' ? '' : path;
  } catch {
    return '';
  }
};

const REFRESH_INTERVAL_MS = 2_000;

const isUnreachableFromHere = (directory: string): boolean => isRemoteWebLoopbackUrl('http://localhost', directory) && !tunnelsInThisBrowser('http://localhost', directory);

export const BrowserEmptyState: React.FC<{
  onOpen: (url: string) => void;
  directory?: string;
  visible: boolean;
}> = ({ onOpen, directory = '', visible }) => {
  const { t } = useI18n();
  const [discovery, setDiscovery] = React.useState<DevServerDiscovery>({ kind: 'loading' });
  const announced = useAnnouncedDevServers(directory);
  const actionUrls = useTerminalStore(useShallow((state) => runningProjectActionPreviewUrls(state.sessions, directory)));
  const [remoteOnly] = React.useState(() => isUnreachableFromHere(directory));
  const [previewUnreachable] = React.useState(() => isPreviewUnreachableFromHere(directory));
  const insideSpace = spaceIdOfLocation(directory) !== null;
  const spaceMark = useSpaceMarkLabel(directory);
  const spaceStopped = useSpaceDirectoryStopped(directory);

  React.useEffect(() => {
    if (spaceStopped) {
      setDiscovery({ kind: 'ready', servers: [] });
      return;
    }
    if (!visible) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();

    const poll = () => {
      void fetchDevServers(controller.signal, directory).then((result) => {
        if (!active) return;
        setDiscovery(result);
        timer = setTimeout(poll, REFRESH_INTERVAL_MS);
      });
    };
    poll();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      controller.abort();
    };
  }, [directory, spaceStopped, visible]);

  const projects = useProjectsStore((state) => state.projects);
  const worktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const folders = React.useMemo<WorkFolder[]>(() => [
    ...projects.map((project) => ({ path: project.path, projectPath: project.path, label: project.label })),
    ...[...worktreesByProject].flatMap(([projectPath, worktrees]) => (
      worktrees.map((worktree) => ({ path: worktree.path, projectPath, label: worktree.title?.trim() || worktree.label }))
    )),
  ], [projects, worktreesByProject]);

  const candidates = React.useMemo(() => placeDevServerCandidates({
    candidates: mergeDevServerCandidates({
      announced,
      actionUrls,
      discovered: discovery.kind === 'ready' ? discovery.servers : null,
    }),
    folders,
    directory,
  }), [actionUrls, announced, directory, discovery, folders]);
  const hiddenPorts = useHiddenDevServerPorts();
  const [showOutsideWork, setShowOutsideWork] = React.useState(false);
  const visibleCandidates = React.useMemo(
    () => candidates.filter((candidate) => candidate.announced || (
      !hiddenPorts.includes(candidate.port)
      && (showOutsideWork || (!candidate.outsideWork && !candidate.notWebPage && !candidate.browserProcess))
    )),
    [candidates, hiddenPorts, showOutsideWork],
  );
  const groups = React.useMemo(() => groupDevServersByFolder(visibleCandidates), [visibleCandidates]);
  const hiddenCount = candidates.length - visibleCandidates.length;
  const unreachableHere = (url: string): boolean => remoteOnly && isLoopbackUrl(url);

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 overflow-hidden bg-background p-6 text-center">
      <OpenChamberLogo width={110} height={110} className="shrink-0 opacity-20" />
      <div className="flex shrink-0 flex-col gap-1">
        <span className="typography-ui-header text-foreground">{t('contextPanel.browser.empty')}</span>
        <span className="typography-micro text-muted-foreground">{t('contextPanel.browser.emptyHint')}</span>
      </div>

      {candidates.length > 0 ? (
        <div className="flex min-h-0 w-full max-w-lg flex-col gap-1 text-start">
          <span className="shrink-0 px-2 pb-1 typography-micro text-muted-foreground">
            {announced.length > 0
              ? t('contextPanel.browser.devServers.justStarted')
              : t('contextPanel.browser.devServers.title')}
          </span>
          {!previewUnreachable && visibleCandidates.some((candidate) => unreachableHere(candidate.url)) ? (
            <span className="shrink-0 px-2 pb-1 typography-micro text-muted-foreground">
              {t('contextPanel.browser.devServers.remoteOnly')}
            </span>
          ) : null}
          <ScrollableOverlay outerClassName="min-h-0" className="flex flex-col gap-3 pe-0.5" disableHorizontal>
            {groups.map((group) => {
              const caption = group.folderName ?? (groups.length > 1 ? t('contextPanel.browser.devServers.otherFolders') : null);
              return (
                <div key={group.folderPath ?? ''} className="flex shrink-0 flex-col">
                  {caption ? (
                    <span className="flex min-w-0 items-center gap-1.5 px-2 pb-0.5 typography-ui-label text-muted-foreground" title={group.folderPath ?? undefined}>
                      {group.folderName ? (
                        <Icon name={group.folderIsWorktree ? 'worktree' : 'folder'} className="size-3.5 shrink-0" aria-hidden="true" />
                      ) : null}
                      <span className="oc-ui-start-align min-w-0 truncate" dir="auto">{caption}</span>
                    </span>
                  ) : null}
                  {group.servers.map((candidate) => {
                    const unreachable = unreachableHere(candidate.url);
                    const address = `${browserUrlLabel(candidate.url) || candidate.url}${pathLabel(candidate.url)}`;
                    const title = candidate.page?.title || candidate.command || address;
                    return (
                      <div key={candidate.port} className="group/server relative flex items-center">
                        <button
                          type="button"
                          className={cn(
                            'flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-start transition-colors focus-visible:outline-none',
                            isMobileSurfaceRuntime() && 'min-h-11',
                            unreachable ? 'cursor-default opacity-60 oc-title-rest' : 'oc-title-rest hover:text-foreground focus-visible:text-foreground',
                          )}
                          aria-disabled={unreachable || undefined}
                          title={[candidate.page?.title, candidate.command].filter(Boolean).join(' · ') || undefined}
                          onClick={() => {
                            if (unreachable) return;
                            clearAnnouncedDevServers(directory);
                            onOpen(candidate.url);
                          }}
                        >
                          {insideSpace ? (
                            <span
                              className="shrink-0 text-muted-foreground"
                              role="img"
                              aria-label={spaceMark ?? t('contextPanel.browser.spaceAddress')}
                              title={spaceMark ?? t('contextPanel.browser.spaceAddress')}
                            >
                              <Icon name="instance" className="size-3.5" aria-hidden="true" />
                            </span>
                          ) : candidate.page?.icon ? (
                            <img src={candidate.page.icon} alt="" className="size-3.5 shrink-0 object-contain" />
                          ) : (
                            <Icon name="global" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className="min-w-0 truncate typography-ui-label" dir="auto">{title}</span>
                          {previewUnreachable ? (
                            <span
                              className="shrink-0 text-muted-foreground"
                              role="img"
                              aria-label={t(insideSpace ? 'contextPanel.browser.devServers.spaceOnlyDesktop' : 'contextPanel.browser.devServers.machineOnlyApps')}
                              title={t(insideSpace ? 'contextPanel.browser.devServers.spaceOnlyDesktop' : 'contextPanel.browser.devServers.machineOnlyApps')}
                            >
                              <Icon name="computer" className="size-3.5" aria-hidden="true" />
                            </span>
                          ) : null}
                          {title === address ? null : (
                            <span
                              className={cn(
                                'ms-auto min-w-0 max-w-[50%] shrink-0 truncate typography-micro tabular-nums text-muted-foreground transition-opacity',
                                !candidate.announced && 'pointer-fine:group-hover/server:opacity-0 pointer-fine:group-has-[[data-hide-port]:focus-visible]/server:opacity-0',
                              )}
                              dir="ltr"
                              title={address}
                            >
                              {address}
                            </span>
                          )}
                        </button>
                        {candidate.announced ? null : (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                data-hide-port=""
                                className="absolute end-0.5 size-7 shrink-0 text-muted-foreground opacity-0 group-hover/server:opacity-100 focus-visible:opacity-100 pointer-coarse:static pointer-coarse:size-11 pointer-coarse:opacity-100"
                                onClick={() => hideDevServerPort(candidate.port)}
                                aria-label={t('contextPanel.browser.devServers.hide', { port: candidate.port })}
                              >
                                <Icon name="eye-off" className="size-3.5" aria-hidden="true" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent sideOffset={6}>{t('contextPanel.browser.devServers.hide', { port: candidate.port })}</TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </ScrollableOverlay>
          {hiddenCount > 0 ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              className="mt-2 h-auto shrink-0 self-start px-2 py-0 typography-micro text-muted-foreground"
              onClick={() => {
                showHiddenDevServerPorts();
                setShowOutsideWork(true);
              }}
            >
              {hiddenCount === 1
                ? t('contextPanel.browser.devServers.showHiddenSingle', { count: hiddenCount })
                : t('contextPanel.browser.devServers.showHiddenPlural', { count: hiddenCount })}
            </Button>
          ) : null}
        </div>
      ) : null}

      {candidates.length === 0 && discovery.kind === 'unavailable' ? (
        <span className="typography-micro text-muted-foreground">
          {t('contextPanel.browser.devServers.unavailable')}
        </span>
      ) : null}
    </div>
  );
};
