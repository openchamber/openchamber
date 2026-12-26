import { effect, signal, Text, View, windowSize } from "nsh";
import type { ScrollRef } from "nsh";

import { itemDirectory } from "@/components/references/acrossRepositories";
import type { ReferencePreviewPurpose } from "@/components/references/ReferencePreview";
import {
  DEFAULT_REPOSITORY_FILTER,
  DEFAULT_TRACKER_FILTER,
  referencePickerItemKey,
  trackerOfSource,
  type ReferencePickerItem,
  type ReferencePickerSelection,
  type ReferencePickerSource,
} from "@/components/references/referencePickerItems";
import type { ReferenceBrowser } from "@/components/references/useReferenceBrowser";
import type { RepositoryReferenceKind, TrackerItemSummary } from "@/lib/api/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { readSourceControlProvider } from "@/lib/source-control/providers/registry";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import { trackerPresentation } from "@/lib/trackers/presentation";
import { readTrackerDescriptor } from "@/lib/trackers/registry";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent } from "./dialog/dialog";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ProviderIcon } from "./provider-icon";
import { ReferenceBrowserList, ReferenceBrowserSearch, ReferenceBrowserTabs } from "./reference-browser";
import { ReferencePreview } from "./reference-preview";
import { ScrollableOverlay } from "./scrollable-overlay";

export type ReferencePickerConfirmFailure = { failedKeys: string[]; message: string };
export type ReferencePickerKeyEvent = { key: string; shiftKey: boolean; preventDefault: () => void };
export type NativeReferenceBrowser = Omit<ReferenceBrowser, "searchRef" | "handleNavigationKey"> & {
  handleNavigationKey: (event: ReferencePickerKeyEvent) => boolean;
  readProviderLabels?: boolean;
};

export type ReferencePickerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: ReferencePickerSource;
  purpose: ReferencePreviewPurpose;
  selection: "multiple" | "single";
  directory: string | null;
  directories?: readonly string[] | null;
  initialGitHubKind?: RepositoryReferenceKind;
  onConfirm: (selections: ReferencePickerSelection[]) => Promise<ReferencePickerConfirmFailure | null>;
  browser?: NativeReferenceBrowser;
  onRetainedItemsChange?: (items: ReadonlyMap<string, ReferencePickerItem>) => void;
  testID?: string;
};

const noop = () => {};
const asyncNoop = async () => {};
const idle = { status: "idle" } as const;
type BrowserDefaults = Pick<ReferencePickerDialogProps, "source" | "directory" | "directories" | "initialGitHubKind"> & { mobile: boolean };

export function emptyReferencePickerBrowser(props: BrowserDefaults): NativeReferenceBrowser {
  const tracker = trackerOfSource(props.source);
  const descriptor = unknownProviderDescriptor("repository");
  return {
    source: props.source,
    directory: props.directory,
    across: props.directories != null,
    acrossProvider: null,
    discussions: false,
    leftOut: [],
    isMobile: props.mobile,
    descriptor,
    term: descriptor.terminology.changeRequest,
    sourceStatus: "ready",
    repositoryKind: props.initialGitHubKind ?? "issue",
    repositoryFilter: DEFAULT_REPOSITORY_FILTER,
    tracker,
    trackerDescriptor: unknownTrackerDescriptor(tracker ?? ""),
    trackerFilter: DEFAULT_TRACKER_FILTER,
    savedFilters: [],
    savedFiltersSettled: false,
    savedFiltersConnected: false,
    query: "",
    debouncedQuery: "",
    setQuery: noop,
    selectRepositoryKind: noop,
    selectRepositoryFilter: noop,
    selectTrackerFilter: noop,
    list: {
      status: "loading", unavailable: null, items: [], hasMore: false, refreshing: false,
      loadingMore: false, error: null, skipped: [], pageReads: [], loadMore: noop, retry: asyncNoop,
      followed: [],
    },
    items: [],
    pullStatusOf: () => idle,
    effectiveHighlightKey: null,
    highlightedItem: null,
    previewKey: null,
    previewItem: null,
    mobilePreviewKey: null,
    closeMobilePreview: noop,
    trackerDetail: idle,
    refreshTrackerDetail: asyncNoop,
    shownTrackerItem: null,
    repositoryDetail: idle,
    repositoryLatestDetail: idle,
    refreshRepositoryDetail: asyncNoop,
    previewRevision: null,
    selectPreviewRevision: noop,
    now: Date.now(),
    handleNavigationKey: () => false,
    showItem: noop,
    openItem: noop,
    labelsWritten: noop,
  };
}

export function ReferencePickerDialog(props: ReferencePickerDialogProps) {
  return () => props.open ? <ReferencePickerSurface {...props} /> : null;
}

function ReferencePickerSurface(props: ReferencePickerDialogProps) {
  const mobile = select(useUIStore, (state) => state.isMobile);
  const checked = signal<ReadonlyMap<string, ReferencePickerItem>>(new Map());
  const diffIncluded = signal<ReadonlySet<string>>(new Set());
  const confirming = signal(false);
  const error = signal<string | null>(null);
  const browser = () => props.browser ?? emptyReferencePickerBrowser({ ...props, mobile: mobile() });
  const multiple = () => props.selection === "multiple";
  const previewItem = () => browser().previewItem;
  const previewKey = () => browser().previewKey;
  const inPreview = () => mobile() && Boolean(browser().mobilePreviewKey && previewItem());
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const scroller = signal<ScrollRef | null>(null);
  let listOffset = 0;
  let wasInPreview = false;

  effect(() => {
    const preview = inPreview();
    const scroll = scroller();
    if (!scroll || preview === wasInPreview) return;
    wasInPreview = preview;
    scroll.scrollTo({ y: preview ? 0 : listOffset, animated: false });
  });

  const replaceChecked = (next: ReadonlyMap<string, ReferencePickerItem>) => {
    checked.set(next);
    props.onRetainedItemsChange?.(next);
  };
  const toggleChecked = (item: ReferencePickerItem) => {
    const key = referencePickerItemKey(item);
    const next = new Map(checked());
    if (next.has(key)) next.delete(key);
    else next.set(key, item);
    replaceChecked(next);
    error.set(null);
  };

  const setIncludeDiff = (key: string, include: boolean) => {
    const next = new Set(diffIncluded());
    if (include) next.add(key);
    else next.delete(key);
    diffIncluded.set(next);
  };
  const toSelection = (item: ReferencePickerItem): ReferencePickerSelection => item.source === "tracker" ? item : {
    source: "repository", reference: item.reference, directory: item.directory,
    includeDiff: diffIncluded().has(referencePickerItemKey(item)),
  };

  const confirm = async (extra: ReferencePickerItem | null) => {
    if (confirming()) return;
    const chosen = new Map(multiple() ? checked() : []);
    if (extra) chosen.set(referencePickerItemKey(extra), extra);
    if (chosen.size === 0) return;
    confirming.set(true);
    error.set(null);
    try {
      const failure = await props.onConfirm([...chosen.values()].map(toSelection));
      if (!failure) {
        props.onOpenChange(false);
        return;
      }
      error.set(failure.message);
      replaceChecked(new Map([...chosen].filter(([key]) => failure.failedKeys.includes(key))));
    } finally {
      confirming.set(false);
    }
  };

  const handleKey = (event: ReferencePickerKeyEvent) => {
    const current = browser();
    if (current.handleNavigationKey(event) || event.key !== "Enter" || !current.highlightedItem) return;
    event.preventDefault();
    if (multiple() && event.shiftKey) {
      toggleChecked(current.highlightedItem);
      return;
    }
    void confirm(multiple() && checked().size > 0 ? null : current.highlightedItem);
  };

  const title = () => browser().tracker
    ? t(`references.picker.title.tracker.${props.purpose}`, { provider: browser().trackerDescriptor.name })
    : t(`references.picker.title.repository.${props.purpose}`, { provider: browser().descriptor.label });
  const hint = () => t(multiple() ? "references.picker.footer.hint.multiple" : "references.picker.footer.hint.single");
  const openSettings = () => {
    const ui = useUIStore.getState();
    ui.setSettingsPage("integrations");
    ui.setSettingsDialogOpen(true);
    props.onOpenChange(false);
  };
  const tabs = () => <ReferenceBrowserTabs browser={browser()} />;
  const search = () => <ReferenceBrowserSearch testID={id("search")} browser={browser()} onKeyDown={handleKey} />;
  const list = () => (
    <ReferenceBrowserList
      testID={id("list")}
      browser={browser()}
      label={title()}
      multiselectable={multiple()}
      onOpenSettings={openSettings}
      rowSelection={(item: ReferencePickerItem, key: string) => ({
        checked: multiple() ? checked().has(key) : null,
        diffIncluded: diffIncluded().has(key),
        onToggle: () => toggleChecked(item),
      })}
      onActivate={(item: ReferencePickerItem) => void confirm(item)}
    />
  );
  const preview = () => {
    const current = browser();
    const item = previewItem();
    const key = previewKey();
    return <ReferencePreview
      testID={id("preview")}
      item={item}
      directory={itemDirectory(item, current.directory)}
      pullStatus={item?.source === "repository" ? current.pullStatusOf(item.reference, item.directory) : idle}
      trackerDetail={current.trackerDetail}
      repositoryDetail={current.repositoryDetail}
      sourceControlProvider={readSourceControlProvider}
      trackerDescriptor={(id) => id === current.tracker ? current.trackerDescriptor : readTrackerDescriptor(id)}
      purpose={props.purpose}
      pinned={!mobile()}
      includeDiff={key !== null && diffIncluded().has(key)}
      onIncludeDiffChange={(include: boolean) => { if (key) setIncludeDiff(key, include); }}
      now={current.now}
      onOpenTrackerItem={(item: TrackerItemSummary) => current.openItem({ source: "tracker", provider: item.provider, item })}
    />;
  };

  const confirmTarget = () => mobile() ? previewItem() : browser().highlightedItem;
  const confirmLabel = () => !multiple() ? t("references.picker.actions.choose")
    : checked().size > 1 ? t("references.picker.actions.attachCount", { count: checked().size })
    : t("references.picker.actions.attach");
  const runConfirm = () => void confirm(multiple() && checked().size > 0 && !(mobile() && previewItem()) ? null : confirmTarget());
  const footerStatus = () => error() ? (
    <Text testID={id("error")} class="min-w-0 shrink break-words text-[12.5px] leading-[18px] text-status-error-text">{error()}</Text>
  ) : (
    <Text testID={id("status")} class="min-w-0 shrink truncate text-[12.5px] leading-[18px] text-muted-foreground">
      {multiple() && checked().size > 0 ? t("references.picker.footer.selected", { count: checked().size }) : mobile() ? "" : hint()}
    </Text>
  );
  const confirmButton = () => (
    <Button
      size="sm" testID={id("confirm")} accessibilityLabel={confirmLabel()} onPress={runConfirm}
      disabled={confirming() || !(Boolean(confirmTarget()) || multiple() && checked().size > 0)}
      class={mobile() ? "flex-1" : undefined}
    >
      {confirming() ? <Icon name="loader-4" class="size-3.5 animate-spin" /> : null}
      <Text>{confirmLabel()}</Text>
    </Button>
  );
  const close = () => props.onOpenChange(false);
  return () => mobile() ? (
    <MobileOverlayPanel
      open
      title={title()}
      onClose={close}
      testID={props.testID}
      scrollContent={false}
      contentMaxHeight={Math.max(0, windowSize().height - 192)}
      renderHeader={(closeButton) => (
        <View class="gap-2 border-b border-edge-muted px-3 py-2">
          <View class="flex-row items-center justify-between gap-2">
            {inPreview() ? (
              <Button variant="ghost" size="sm" testID={id("back")} onPress={() => browser().closeMobilePreview()} class="-ms-1">
                <Icon name="arrow-left-s" class="size-4" />
                <Text>{t("references.picker.actions.back")}</Text>
              </Button>
            ) : <Text class="min-w-0 shrink text-[13.5px] leading-5 font-semibold text-foreground">{title()}</Text>}
            {closeButton}
          </View>
          {inPreview() ? null : [tabs(), search()]}
        </View>
      )}
      footer={(
        <View class="gap-2">
          {error() || checked().size > 0 ? footerStatus() : null}
          <View class="flex-row items-center gap-2">
            {inPreview() && multiple() ? (() => {
              const item = previewItem();
              return item ? <Button
                variant="outline" size="sm" class="flex-1" testID={id("select")}
                onPress={() => toggleChecked(item)}
                label={checked().has(referencePickerItemKey(item)) ? t("references.picker.actions.unselect") : t("references.picker.actions.select")}
              /> : null;
            })() : null}
            {confirmButton()}
          </View>
        </View>
      )}
    >
      <ScrollableOverlay
        ref={(scroll) => scroller.set(scroll)}
        onScroll={({ offset }) => { if (!inPreview()) listOffset = offset.y; }}
        outerClass="min-h-0 flex-1"
        disableHorizontal
      >
        {inPreview() ? <View class="px-2 py-1">{preview()}</View> : list()}
      </ScrollableOverlay>
    </MobileOverlayPanel>
  ) : (
    <Dialog open onOpenChange={props.onOpenChange}>
      <DialogContent
        testID={props.testID}
        class={`h-[${Math.min(windowSize().height * 0.9, 928)}px] w-[${Math.min(windowSize().width - 32, 1152)}px] max-w-6xl gap-0 overflow-hidden p-0`}
        accessibilityLabel={title()}
        accessibilityDescription={hint()}
      >
        <View class="shrink-0 gap-3 border-b border-edge px-5 pb-3 pt-4">
          <View class="flex-row flex-wrap items-center gap-3 pe-8">
            <View role="header" class="shrink-0 flex-row items-center gap-2 text-[14px] leading-5 font-semibold">
              {browser().tracker ? <Icon name={trackerPresentation(browser().tracker).icon === "linear" ? "linear" : "record-circle"} class="size-5" />
                : <ProviderIcon descriptor={browser().descriptor} className="size-5" />}
              <Text>{title()}</Text>
            </View>
            {tabs()}
            {search()}
          </View>
        </View>
        <View class="min-h-0 flex-1 flex-row">
          <View class="min-h-0 min-w-0 border-e border-edge" style={{ width: "41.6667%" }}>
            <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="min-h-full" disableHorizontal>{list()}</ScrollableOverlay>
          </View>
          <View class="min-h-0 min-w-0 flex-1">{preview()}</View>
        </View>
        <View class="shrink-0 flex-row items-center gap-3 border-t border-edge px-5 py-3">
          <View class="min-w-0 flex-1">{footerStatus()}</View>
          <Button size="sm" variant="outline" testID={id("cancel")} onPress={close} label={t("references.picker.actions.cancel")} />
          {confirmButton()}
        </View>
      </DialogContent>
    </Dialog>
  );
}
