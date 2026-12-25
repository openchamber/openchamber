import { signal, Text, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { clearAnnouncedDevServers, useAnnouncedDevServers } from "@/lib/browser/announcedServers";
import {
  DevTunnelUnavailableError,
  isPreviewUnreachableFromHere,
  isRemoteWebLoopbackUrl,
  resolveBrowsableUrl,
  tunnelsInThisBrowser,
} from "@/lib/browser/devTunnel";
import { fetchDevServers, groupDevServersByFolder, mergeDevServerCandidates, placeDevServerCandidates } from "@/lib/browser/devServers";
import type { DevServerDiscovery, WorkFolder } from "@/lib/browser/devServers";
import { getHiddenDevServerPorts, hideDevServerPort, showHiddenDevServerPorts } from "@/lib/browser/hiddenDevServers";
import { browserUrlLabel, isLoopbackUrl } from "@/lib/browser/url";
import { nodeIdOfLocation, spaceIdOfLocation } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { useSpacesStore } from "@/lib/spaces/spaces-state";
import { isStoppedSpaceEntry } from "@/lib/spaces/spaces-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { runningProjectActionPreviewUrls, useTerminalStore } from "@/stores/useTerminalStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { BrowserPaneProps } from "../../ui/browser-pane";
import type { BrowserServer } from "../../ui/browser-empty-state";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";

const EMPTY_FOLDERS: readonly WorkFolder[] = [];

const pathLabel = (url: string): string => {
  try {
    const path = new URL(url).pathname;
    return path === "/" ? "" : path;
  } catch {
    return "";
  }
};

export const isTunnelUnavailable = (error: Error): boolean => error instanceof DevTunnelUnavailableError;

type BrowserAddressResolver = {
  resolve: (url: string, directory: string) => Promise<string>;
  reachesOnlyRemotely: (url: string, directory: string) => boolean;
};

const SHARED_RESOLVER: BrowserAddressResolver = {
  resolve: resolveBrowsableUrl,
  reachesOnlyRemotely: isRemoteWebLoopbackUrl,
};

export async function resolveBrowserAddress(url: string, directory: string, resolver: BrowserAddressResolver = SHARED_RESOLVER): Promise<string> {
  const target = await resolver.resolve(url, directory);
  if (target === url && resolver.reachesOnlyRemotely(url, directory)) throw new DevTunnelUnavailableError(url);
  return target;
}

export function spaceMarkLabel(directory: Accessor<string>): Accessor<string | null> {
  const entry = select(useSpacesStore, (state) => {
    const spaceId = spaceIdOfLocation(directory());
    return spaceId ? state.journey?.get(spaceId) : undefined;
  });
  return memo(() => {
    if (spaceIdOfLocation(directory()) === null) return null;
    const current = entry();
    if (!current) return t("contextPanel.browser.spaceAddress");
    const place = current.machine ?? (current.placeId === "docker" ? t("spaces.create.place.localDocker") : current.placeId);
    return `${current.name} · ${place}`;
  });
}

export const addressMarkOf = (directory: string, address: string, label: string | null): BrowserPaneProps["addressMark"] => (
  spaceIdOfLocation(directory) !== null && isLoopbackUrl(address)
    ? { icon: "instance", label: label ?? t("contextPanel.browser.spaceAddress") }
    : undefined
);

export function browserEmptyStateData(directory: Accessor<string>, spaceMark: Accessor<string | null>): NonNullable<BrowserPaneProps["emptyState"]> {
  const announced = useHook(() => useAnnouncedDevServers(directory()));
  const projects = select(useProjectsStore, (state) => state.projects);
  const worktreesByProject = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const terminalSessions = select(useTerminalStore, (state) => state.sessions);
  const spaceStopped = select(useSpacesStore, (state) => {
    const spaceId = spaceIdOfLocation(directory());
    return spaceId !== null && isStoppedSpaceEntry(state.journey?.get(spaceId));
  });
  const hiddenPorts = signal<readonly number[]>(getHiddenDevServerPorts());

  const folders = memo<readonly WorkFolder[]>(() => {
    const list = projects();
    const worktrees = worktreesByProject();
    if (list.length === 0 && worktrees.size === 0) return EMPTY_FOLDERS;
    return [
      ...list.map((project) => ({ path: project.path, projectPath: project.path, label: project.label })),
      ...[...worktrees].flatMap(([projectPath, entries]) => (
        entries.map((worktree) => ({ path: worktree.path, projectPath, label: worktree.title?.trim() || worktree.label }))
      )),
    ];
  });

  const resolveServers = ({ discovery, directory: folder, isVisible }: {
    discovery: DevServerDiscovery;
    directory: string;
    isVisible: (server: BrowserServer) => boolean;
  }) => {
    const candidates = placeDevServerCandidates({
      candidates: mergeDevServerCandidates({
        announced: announced(),
        actionUrls: runningProjectActionPreviewUrls(terminalSessions(), folder),
        discovered: discovery.kind === "ready" ? discovery.servers : null,
      }),
      folders: folders(),
      directory: folder,
    }).map((candidate): BrowserServer & { folderPath: string | null; folderName: string | null; folderIsWorktree: boolean } => ({
      ...candidate,
      address: `${browserUrlLabel(candidate.url) || candidate.url}${pathLabel(candidate.url)}`,
      loopback: isLoopbackUrl(candidate.url),
    }));
    const shown = candidates.filter(isVisible);
    return {
      groups: groupDevServersByFolder(shown),
      hiddenCount: candidates.length - shown.length,
      hasAnnouncements: candidates.some((candidate) => candidate.announced),
    };
  };

  return {
    get remoteOnly() {
      return isRemoteWebLoopbackUrl("http://localhost", directory()) && !tunnelsInThisBrowser("http://localhost", directory());
    },
    get previewUnreachable() {
      return isPreviewUnreachableFromHere(directory());
    },
    get insideSpace() {
      return spaceIdOfLocation(directory()) !== null;
    },
    get spaceMark() {
      return spaceMark();
    },
    get spaceStopped() {
      return spaceStopped();
    },
    get hiddenPorts() {
      return hiddenPorts();
    },
    fetchDevServers,
    resolveServers,
    clearAnnouncedDevServers,
    hideDevServerPort: (port: number) => {
      hideDevServerPort(port);
      hiddenPorts.set(getHiddenDevServerPorts());
    },
    showHiddenDevServerPorts: () => {
      showHiddenDevServerPorts();
      hiddenPorts.set(getHiddenDevServerPorts());
    },
  };
}

function machineNameOf(directory: string): Accessor<string | null> {
  const nodeId = nodeIdOfLocation(directory);
  const mark = select(useNodesStore, (state) => (nodeId ? state.nodes.get(nodeId) ?? null : null));
  return () => (nodeId === null ? null : mark()?.name || t("sessions.sidebar.grouping.machineUnnamed"));
}

const unreachableTitleKey = (directory: string) => {
  if (spaceIdOfLocation(directory) !== null) return "contextPanel.browser.spaceLoopback.title";
  return nodeIdOfLocation(directory) !== null ? "contextPanel.browser.machineLoopback.title" : "contextPanel.browser.remoteLoopback.title";
};

const tunnelFailedHintKey = (directory: string) => {
  if (spaceIdOfLocation(directory) !== null) return "contextPanel.browser.spaceTunnelFailedHint";
  return nodeIdOfLocation(directory) !== null ? "contextPanel.browser.machineTunnelFailedHint" : "contextPanel.browser.tunnelFailedHint";
};

export function BrowserTunnelFailed(props: { directory: string; url: string; onlyOnHub?: string | null; onRetry?: () => void; testID?: string }): JSX.Element {
  const machine = machineNameOf(props.directory);
  const blocked = () => isRemoteWebLoopbackUrl(props.url, props.directory) && !tunnelsInThisBrowser(props.url, props.directory);
  return (
    <View testID={props.testID} class="absolute inset-0 items-center justify-center gap-2 bg-background p-6">
      {spaceIdOfLocation(props.directory) !== null ? (
        <View accessibilityElementsHidden class="text-muted-foreground opacity-70">
          <Icon name="instance" class="size-8" />
        </View>
      ) : null}
      {props.onlyOnHub ? (
        <>
          <Text class="text-center text-[14px] leading-[20px] text-foreground">
            {t("contextPanel.browser.machinePreviewOnlyOnHub.title", { machine: machine() ?? "" })}
          </Text>
          <Text class="text-center text-[12px] leading-[17px] text-muted-foreground">
            {t("contextPanel.browser.machinePreviewOnlyOnHub.hint", { hub: props.onlyOnHub })}
          </Text>
        </>
      ) : blocked() ? (
        <>
          <Text class="text-center text-[14px] leading-[20px] text-foreground">
            {t(unreachableTitleKey(props.directory), { url: browserUrlLabel(props.url), machine: machine() ?? "" })}
          </Text>
          <Text class="text-center text-[12px] leading-[17px] text-muted-foreground">{t("contextPanel.browser.remoteLoopback.hint")}</Text>
        </>
      ) : (
        <>
          <Text class="text-center text-[14px] leading-[20px] text-foreground">{t("contextPanel.browser.tunnelFailed")}</Text>
          <Text class="text-center text-[12px] leading-[17px] text-muted-foreground">
            {t(tunnelFailedHintKey(props.directory), { url: props.url, machine: machine() ?? "" })}
          </Text>
        </>
      )}
      {props.onRetry && !props.onlyOnHub ? (
        <Button testID={props.testID ? `${props.testID}-retry` : undefined} size="sm" variant="outline" class="mt-2" label={t("contextPanel.preview.actions.retry")}
          onPress={() => props.onRetry?.()} />
      ) : null}
    </View>
  );
}
