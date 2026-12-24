import * as React from "react";

import { DEFAULT_REPOSITORY_FILTER, referencePickerItemKey } from "@/components/references/referencePickerItems";
import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import {
  useRepositoryPullStatuses, useRepositoryReadContext, useRepositoryReferenceDetail, useRepositoryReferenceList, useTrackerItemDetail,
} from "@/components/references/referenceSources";
import { IDLE_PULL_STATUS } from "@/components/references/useReferenceBrowser";
import { useLinkRepository } from "@/components/sourceBoard/boardRepository";
import {
  isSameRepositoryItemLink, settleTrackerItemRequest, trackerTargetOfUrl, useShowTrackerItem, wasTrackerItemRequested,
} from "@/components/sourceBoard/openTrackerItem";
import { useBoardRevalidation } from "@/components/sourceBoard/useBoardRevalidation";
import { useMinuteTickerNow } from "@/hooks/useDurationTicker";
import type { RepositoryReference, RepositoryReferenceKind } from "@/lib/api/types";
import { useI18n } from "@/lib/i18n";
import { repositoryItemLink, repositoryLinkContextOfUrl } from "@/lib/source-control/repositoryLinks";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import { isTrackedWorkItem } from "@/lib/trackedItems/model";
import type { TrackedItem } from "@/lib/trackedItems/model";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";
import { useTrackerSourceStatus } from "@/lib/trackers/sources";
import { openExternalUrl } from "@/lib/url";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { useHook } from "../../state/hooks/use-hook";
import { useFireworksCelebration } from "../../ui/fireworks-context";
import { TrackerItemView } from "../../ui/tracker-item-view";
import type { TrackerItemRead } from "../../ui/tracker-item-view";
import { useSourceItem } from "../shell/source-item";
import type { SourceItemInput } from "../shell/source-item";

export type TrackerTabInput = {
  url: string;
  directory: string;
  panelDirectory: string;
  foreign: boolean;
  visible: boolean;
  celebrate: (volleys: number) => void;
};

const NO_FOLLOWED: TrackedItem[] = [];
const noop = () => undefined;
const IDLE = { status: "idle" } as const;

function useLinkItem({ enabled, directory, url, kind, linked }: {
  enabled: boolean;
  directory: string;
  url: string;
  kind: RepositoryReferenceKind;
  linked: boolean;
}) {
  const first = useRepositoryReferenceList({ enabled, directory, kind, filter: DEFAULT_REPOSITORY_FILTER, query: url, linked });
  const urls = useRepositoryUrlMatcher();
  const named = (items: readonly RepositoryReference[]) => items.find((item) => isSameRepositoryItemLink(item.url, url, urls)) ?? null;
  const pullUrl = React.useMemo(() => {
    const context = kind === "issue" ? repositoryLinkContextOfUrl(url, urls) : null;
    const item = urls.match(url);
    return context?.descriptor.terminology.sharedNumberSpace && item ? repositoryItemLink(context, "pull", item.number) : null;
  }, [kind, url, urls]);
  const answered = (lookup: { status: string; refreshing?: boolean }) => (lookup.status === "ready" || lookup.status === "unavailable") && !lookup.refreshing;
  const [missingFor, setMissingFor] = React.useState<string | null>(null);
  const issueMissing = missingFor === url;
  if (enabled && pullUrl && !issueMissing && answered(first) && !named(first.items)) setMissingFor(url);
  const pull = useRepositoryReferenceList({
    enabled: enabled && issueMissing && pullUrl !== null, directory, kind: "pull", filter: DEFAULT_REPOSITORY_FILTER, query: pullUrl ?? "", linked,
  });
  const lookup = issueMissing ? pull : first;
  const reference = named(lookup.items);
  return { lookup, reference, missing: enabled && answered(lookup) && !reference };
}

function useTabSource(
  item: ReferencePickerItem | null,
  input: Omit<SourceItemInput, "item" | "project" | "worktreeAvailable">,
  openTrackerItem: (url: string) => void,
  openStackLayer: (url: string) => void,
): TrackerItemRead | null {
  const now = useMinuteTickerNow(true);
  const { preview, controls } = useSourceItem({ ...input, item, project: null, worktreeAvailable: false });
  if (!item) return null;
  return {
    kind: "item",
    source: {
      browser: { previewKey: referencePickerItemKey(item) },
      preview: {
        ...preview,
        now,
        onOpenTrackerItem: (child) => openTrackerItem(child.url),
        onOpenStackLayer: (layer) => openStackLayer(layer.url),
      },
      controls: controls.actions ? { ...controls, actions: { ...controls.actions, mergeable: undefined } } : controls,
    },
  };
}

function useRepositoryTab({ url, directory, panelDirectory, foreign, visible, celebrate }: TrackerTabInput, kind: RepositoryReferenceKind): TrackerItemRead {
  const { t } = useI18n();
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const linkRepository = useLinkRepository(directory, url);
  const readDirectory = linkRepository.directory;
  const urls = useRepositoryUrlMatcher();
  const actionContext = useRepositoryReadContext(readDirectory);
  const boundContext = actionContext && actionContext !== "missing" ? actionContext : null;
  const bound = useLinkItem({ enabled: linkRepository.status === "ready", directory: readDirectory, url, kind, linked: false });

  const linkHost = urls.match(url);
  const sameHost = boundContext !== null && linkHost?.provider === boundContext.provider && linkHost.instance === boundContext.instance;
  const boundGaveUp = linkRepository.status === "ready" && !bound.reference
    && (bound.missing || (bound.lookup.status === "error" && !linkRepository.owned));
  const outside = useLinkItem({ enabled: boundGaveUp && sameHost, directory: readDirectory, url, kind, linked: true });
  const reference = bound.reference ?? outside.reference;
  const lookup = bound.reference || !boundGaveUp ? bound.lookup : outside.lookup;
  const followed = React.useMemo(
    () => lookup.followed.filter((item) => !isTrackedWorkItem(item) && item.number === reference?.number),
    [lookup.followed, reference],
  );
  useTrackedItems(visible ? followed : NO_FOLLOWED);

  const { detail, refresh: refreshDetail } = useRepositoryReferenceDetail(readDirectory, reference, true);
  const pullStatusOf = useRepositoryPullStatuses(readDirectory, reference ? [reference] : []);
  const { retry: retryLookup } = lookup;
  const refresh = React.useCallback(
    () => Promise.all([refreshDetail(), retryLookup()]).then(() => undefined),
    [refreshDetail, retryLookup],
  );
  const showTrackerItem = useShowTrackerItem();
  const item = React.useMemo<ReferencePickerItem | null>(() => (reference ? { source: "repository", reference } : null), [reference]);
  const source = useTabSource(item, {
    directory: readDirectory,
    actionContext,
    detail,
    trackerDetail: IDLE,
    trackerItem: null,
    pullStatus: reference?.kind === "pull" ? pullStatusOf(reference) : IDLE_PULL_STATUS,
    links: {
      project: { id: activeProjectId ?? "", path: directory },
      repository: readDirectory,
      projectOwnsDirectory: () => !foreign,
      currentDirectory: panelDirectory,
    },
    refresh,
    refreshTracker: refresh,
    onTrackerChanged: noop,
    celebrate,
  }, noop, (layer) => { showTrackerItem(layer, directory); });

  if (source) return source;
  if (boundGaveUp && (!sameHost || outside.missing || outside.lookup.status === "error")) return { kind: "unavailable", shouldFallBack: true };
  if (linkRepository.status === "failed") return { kind: "failed", message: t("gitView.empty.discoverFailed"), retry: linkRepository.retry };
  return lookup.status === "error" ? { kind: "failed", message: lookup.error ?? undefined, retry: () => void retryLookup() } : { kind: "loading" };
}

function useWorkItemTab({ visible, celebrate }: TrackerTabInput, target: { provider: string; identifier: string; instance: string }): TrackerItemRead {
  const { provider, identifier, instance } = target;
  const source = useTrackerSourceStatus(provider);
  const { detail, refresh, refreshFromHost, followed } = useTrackerItemDetail(source === "ready" ? { provider, id: identifier, identifier, instance } : null, true);
  useTrackedItems(visible ? followed : NO_FOLLOWED);
  const showTrackerItem = useShowTrackerItem();
  const value = detail.status === "ready" ? detail.value : null;
  const item = React.useMemo<ReferencePickerItem | null>(() => (value ? { source: "tracker", provider, item: value } : null), [provider, value]);
  const shown = useTabSource(source === "ready" ? item : null, {
    directory: null,
    actionContext: null,
    detail: IDLE,
    trackerDetail: detail,
    trackerItem: value,
    pullStatus: IDLE_PULL_STATUS,
    refresh,
    refreshTracker: refreshFromHost,
    onTrackerChanged: () => void refresh(),
    celebrate,
  }, (url) => { showTrackerItem(url, null); }, noop);

  if (source !== "ready") return { kind: "unavailable", shouldFallBack: true };
  if (shown) return shown;
  return detail.status === "error" ? { kind: "failed", message: detail.error, retry: () => void refresh(), shouldFallBack: true } : { kind: "loading" };
}

type Target = ReturnType<typeof trackerTargetOfUrl>;

function TargetView(props: { target: Target; input: TrackerTabInput; tabId: string; testID?: string }) {
  const target = props.target;
  const read: () => TrackerItemRead = !target ? () => ({ kind: "unavailable" })
    : target.source === "tracker" ? useHook(() => useWorkItemTab(props.input, target))
    : useHook(() => useRepositoryTab(props.input, target.kind));
  return (
    <TrackerItemView
      testID={props.testID}
      url={props.input.url}
      panelDirectory={props.input.panelDirectory}
      tabId={props.tabId}
      read={read()}
      requested={() => wasTrackerItemRequested(props.input.panelDirectory, props.tabId)}
      settleRequest={() => settleTrackerItemRequest(props.input.panelDirectory, props.tabId)}
      openExternal={(url) => void openExternalUrl(url)}
    />
  );
}

export function TrackerTab(props: Omit<TrackerTabInput, "celebrate"> & { tabId: string; testID?: string }) {
  const { triggerFireworks } = useFireworksCelebration();
  const celebrate = (volleys: number) => triggerFireworks({ kind: "merge", volleys });
  const target = useHook(() => {
    useBoardRevalidation(props.visible);
    return trackerTargetOfUrl(props.url, useRepositoryUrlMatcher(), useTrackerUrlMatcher());
  });
  const targets = () => [{ key: JSON.stringify([props.url, target()]), target: target() }];
  return (
    <Each of={targets()} key={(entry) => entry.key}>{(entry) => (
      <TargetView
        target={entry().target}
        input={{ url: props.url, directory: props.directory, panelDirectory: props.panelDirectory, foreign: props.foreign, visible: props.visible, celebrate }}
        tabId={props.tabId}
        testID={props.testID}
      />
    )}</Each>
  );
}
