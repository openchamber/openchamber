import { host, signal, View } from "nsh";

import { DEFAULT_REPOSITORY_FILTER, DEFAULT_TRACKER_FILTER, referencePickerItemKey } from "@/components/references/referencePickerItems";
import type { ReferenceBrowser } from "@/components/references/useReferenceBrowser";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { nativeReferenceBrowser } from "../../src/app/shell/source-board-body";
import { setLocale } from "../../src/lib/i18n";
import { MobileSourceBoard, SourceBoardView } from "../../src/ui/source-board-view";
import type { SourceBoardProps } from "../../src/ui/source-board-view";
import {
  descriptor, disconnectedMessage, fixtureItem, issue, issueLink, siteB, sourceBoardViewState, tracker, workspace,
} from "../../src/ui/source-board-view.states";
import { probe } from "../probe";

const noOp = () => undefined;
const asyncNoOp = async () => undefined;
const idle = { status: "idle" } as const;
const fixtureRow = { source: "tracker", provider: tracker, item: fixtureItem } as const;
const fixtureKey = referencePickerItemKey(fixtureRow);
const provider = unknownProviderDescriptor("");

export function SourceBoardViewFixture() {
  const state = sourceBoardViewState(String(host.params.state ?? ""));
  if (state.dir === "rtl") void setLocale("ar");
  const active = state.source === "tracker" || state.source === "cross-site";
  const project = state.source === "no-source" || state.source === "pending" || state.source === "failed" ? workspace : null;
  const query = signal("");
  const mobilePreview = signal<string | null>(null);
  const focus = signal(state.source === "cross-site" ? { provider: tracker, instance: siteB, identifier: issue, url: issueLink } : null);
  const setQuery = (next: string) => {
    if (next) probe(`list:${next}`)();
    query.set(next);
  };
  const showItem = (key: string) => { if (state.mobile) mobilePreview.set(key); };
  return () => {
    const failed = state.source === "cross-site" && query() === issueLink;
    const selected = state.item && (!state.mobile || mobilePreview() === fixtureKey);
    const browser = {
      source: `tracker:${tracker}`, directory: null, across: false, acrossProvider: null, leftOut: [], discussions: false,
      descriptor: provider, isMobile: state.mobile, term: provider.terminology.changeRequest, sourceStatus: "ready", repositoryKind: "issue",
      repositoryFilter: DEFAULT_REPOSITORY_FILTER, tracker, trackerDescriptor: descriptor, trackerFilter: DEFAULT_TRACKER_FILTER,
      savedFilters: [], savedFiltersSettled: true, savedFiltersConnected: true, query: query(), debouncedQuery: query(), setQuery,
      selectRepositoryKind: noOp, selectRepositoryFilter: noOp, selectTrackerFilter: noOp,
      list: { status: failed ? "error" : "ready", items: state.item ? [fixtureItem] : [], followed: [], hasMore: false, refreshing: false, loadingMore: false,
        error: failed ? disconnectedMessage : null, unavailable: null, skipped: [], pageReads: [], loadMore: noOp, retry: asyncNoOp },
      items: state.item ? [fixtureRow] : [], pullStatusOf: () => idle, effectiveHighlightKey: state.item ? fixtureKey : null,
      highlightedItem: state.item ? fixtureRow : null, previewItem: selected ? fixtureRow : null, previewKey: selected ? fixtureKey : null,
      mobilePreviewKey: mobilePreview(), closeMobilePreview: () => mobilePreview.set(null), trackerDetail: selected ? { status: "ready", value: fixtureItem } : idle,
      refreshTrackerDetail: asyncNoOp, shownTrackerItem: selected ? fixtureItem : null, repositoryDetail: idle, repositoryLatestDetail: idle,
      refreshRepositoryDetail: asyncNoOp, previewRevision: null, selectPreviewRevision: noOp, now: 1783200000000,
      searchRef: { current: null },
      handleNavigationKey: ({ key }: { key: string }) => {
        if (key !== "Enter" || !state.item) return false;
        showItem(fixtureKey);
        return true;
      },
      showItem,
      openItem: (item) => { probe("opened-preview")(); showItem(referencePickerItemKey(item)); }, labelsWritten: noOp,
    } satisfies ReferenceBrowser;
    const board: SourceBoardProps = {
      open: state.open, testID: state.id, initialWidth: state.width, dir: state.dir, projects: project ? [project] : [], project,
      repository: project ? {
        root: project.path, directory: project.path, status: state.source === "pending" ? "pending" : state.source === "failed" ? "failed" : "ready",
        repositories: [], all: false, allAvailable: false, choosable: false, retry: probe("retry-discovery"),
      } : undefined,
      onOpenSettings: probe("open-settings"), onListWidthChange: (width) => probe(`width:${Math.round(width)}`)(),
      trackerTabs: active ? [{ ...descriptor, icon: "record-circle" }] : [], trackersPending: state.source === "tracker-pending",
      get trackerFocus() { return focus(); }, onTrackerFocusTaken: () => focus.set(null), readFocusedTrackerItem: async ({ instance, identifier }) => {
        probe(`get:${instance}:${identifier}`)(); throw new Error(disconnectedMessage);
      },
      active: active ? {
        scopeKey: state.id, tab: `tracker:${tracker}`, browser: state.mobile ? nativeReferenceBrowser(browser, probe("focus-search")) : browser,
        previewLabel: selected ? issue : undefined,
        preview: { item: browser.previewItem, directory: null, pullStatus: idle, trackerDetail: browser.trackerDetail, repositoryDetail: idle, now: browser.now },
        refreshList: async () => { probe("refresh-list")(); },
      } : null,
    };
    return <View testID="fixture" class="self-start bg-background p-4 text-foreground">
      <View class="relative" style={{ width: state.width, height: 620, direction: state.dir }}>
        {state.mobile ? <MobileSourceBoard {...board} onLeave={probe("leave")} onClose={probe("close")} /> : <SourceBoardView {...board} />}
      </View>
    </View>;
  };
}
