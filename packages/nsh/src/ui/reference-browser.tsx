import { computed, effect, keymap, signal, Text, View } from "nsh";
import type { InputRef, JSX } from "nsh";

import type { ReferenceFilterGroup, ReferenceFilterLabelSection } from "@/components/references/referenceFilterPanel";
import {
  REPOSITORY_PEOPLE,
  REPOSITORY_PEOPLE_LABEL_KEYS,
  REPOSITORY_STATE_LABEL_KEYS,
  REPOSITORY_STATES,
  TRACKER_PEOPLE_FILTERS,
  TRACKER_PEOPLE_LABEL_KEYS,
  TRACKER_PRIORITY_FILTERS,
  TRACKER_PRIORITY_LABEL_KEYS,
  peopleQualifierIn,
  referencePickerItemKey,
  repositoryKindOfTab,
  repositoryKindTabs,
  stateQualifierIn,
  trackerSavedFilterOptions,
  trackerStateFilterLabel,
  type ReferencePickerItem,
  type ReferencePickerSource,
  type TrackerReferenceFilter,
} from "@/components/references/referencePickerItems";
import type { CachedValue } from "@/components/references/referenceCache";
import type {
  ChangeRequestListStatus,
  RepositoryReference,
  RepositoryReferenceFilter,
  RepositoryReferenceKind,
  TrackerDescriptor,
  TrackerSavedFilter,
} from "@/lib/api/types";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import { normalizeLabelFilter } from "@/lib/source-control/repositoryFilterMemory";

import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { oneLine } from "../lib/one-line";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input, InputEscapeAction } from "./input/input";
import { ReferenceFilterPanel } from "./reference-filter-panel";
import { ReferencePickerRow } from "./reference-picker-row";
import { rowTooltip } from "./row-tooltip";
import { SortableTabsStrip } from "./sortable-tabs-strip";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const NO_PULLS_KEYS = {
  pullRequest: "references.picker.empty.pulls",
  mergeRequest: "references.picker.empty.mergeRequests",
  change: "references.picker.empty.changes",
} as const satisfies Record<ChangeRequestTerm, string>;

const NO_LABEL_NAMES: readonly string[] = [];

export type ReferenceBrowserListView = {
  status: string;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  loadingMore: boolean;
  refreshing: boolean;
  retry: () => void;
  unavailable?: string | null;
};

export type ReferenceBrowserCached = CachedValue<ChangeRequestListStatus | null>;

export type ReferenceBrowserView = {
  readProviderLabels?: boolean;
  source: ReferencePickerSource;
  directory: string | null;
  across: boolean;
  discussions: boolean;
  isMobile: boolean;
  descriptor: { label: string; features: { advancedSearch: boolean } };
  term: ChangeRequestTerm;
  sourceStatus: string;
  repositoryKind: RepositoryReferenceKind;
  repositoryFilter: RepositoryReferenceFilter;
  tracker: string | null;
  trackerDescriptor: TrackerDescriptor;
  trackerFilter: TrackerReferenceFilter;
  savedFilters: readonly TrackerSavedFilter[];
  savedFiltersSettled: boolean;
  savedFiltersConnected: boolean;
  query: string;
  debouncedQuery: string;
  setQuery: (query: string) => void;
  selectRepositoryKind: (kind: RepositoryReferenceKind) => void;
  selectRepositoryFilter: (patch: Partial<RepositoryReferenceFilter>) => void;
  selectTrackerFilter: (patch: Partial<TrackerReferenceFilter>) => void;
  list: ReferenceBrowserListView;
  items: readonly ReferencePickerItem[];
  pullStatusOf: (reference: RepositoryReference, directory?: string) => ReferenceBrowserCached;
  effectiveHighlightKey: string | null;
  now: number;
  showItem: (key: string) => void;
};

export function ReferenceBrowserTabs(props: { browser: ReferenceBrowserView; testID?: string }) {
  return () => {
    const browser = props.browser;
    if (browser.source !== "repository") return null;
    const tabs = repositoryKindTabs(t, browser.term, browser.discussions).map((tab) => ({ ...tab, icon: <Icon name={tab.icon} class="size-3.5" /> }));
    return (
      <View testID={props.testID} class={browser.isMobile ? "w-full" : tabs.length > 2 ? "w-[24rem]" : "w-[16rem]"}>
        <SortableTabsStrip
          items={tabs}
          activeId={browser.repositoryKind}
          label={t("references.picker.filter.label")}
          closeLabel={(label: string) => label}
          onSelect={(id: string) => browser.selectRepositoryKind(repositoryKindOfTab(id))}
          variant="active-pill"
          layoutMode="fit"
        />
      </View>
    );
  };
}

function ReferenceFilterMenu(props: { browser: ReferenceBrowserView; normalizeLabelFilter?: (labels: string[]) => string[] }) {
  const filter = computed(() => {
    const browser = props.browser;
    const { source, trackerDescriptor } = browser;
    const { state, people, priority, saved } = browser.trackerFilter;
    const { filters } = trackerDescriptor.capabilities;
    const repository = browser.repositoryFilter;
    const labelsAvailable = source === "repository" && !browser.across && browser.repositoryKind !== "discussion" && Boolean(browser.directory);
    const shownLabels = labelsAvailable ? repository.labels : NO_LABEL_NAMES;
    const labelSummary = shownLabels.length === 0 ? null : shownLabels.length === 1 ? shownLabels[0] : `${shownLabels[0]} +${shownLabels.length - 1}`;
    const appliedNames = shownLabels.join(", ");
    const advancedSearch = source === "repository" && browser.descriptor.features.advancedSearch;
    const stateQualifier = advancedSearch ? stateQualifierIn(browser.query) : null;
    const peopleQualifier = advancedSearch ? peopleQualifierIn(browser.query) : null;
    const statusText = stateQualifier !== null
      ? stateQualifier
      : source === "repository"
        ? t(REPOSITORY_STATE_LABEL_KEYS[repository.state])
        : trackerStateFilterLabel(state, t);
    const peopleText = peopleQualifier !== null
      ? peopleQualifier
      : source === "repository"
        ? (repository.people === "any" ? null : t(REPOSITORY_PEOPLE_LABEL_KEYS[repository.people]))
        : (people === "any" ? null : t(TRACKER_PEOPLE_LABEL_KEYS[people]));
    const savedName = saved
      ? browser.savedFilters.find((filter) => filter.id === saved)?.name
        ?? (browser.savedFiltersSettled && browser.savedFiltersConnected ? null : t("references.picker.filter.group.saved"))
      : null;
    const summary = [savedName, statusText, peopleText, source === "repository" ? labelSummary : priority === "all" ? null : t(TRACKER_PRIORITY_LABEL_KEYS[priority])]
      .filter(Boolean)
      .join(" · ");
    const title = source === "repository" ? [statusText, peopleText, appliedNames || null].filter(Boolean).join(" · ") : summary;
    const filterLabel = t("references.picker.filter.label");

    const group = <T extends string>(
      label: string,
      value: T,
      options: readonly T[],
      labelOf: (option: T) => string,
      onSelect: (option: T) => void,
      takenQualifier: string | null = null,
    ): ReferenceFilterGroup => ({
      label: takenQualifier ? `${label} · ${takenQualifier}` : label,
      value: takenQualifier ? "" : value,
      options: options.map((option) => ({ value: option, label: labelOf(option) })),
      onSelect: (next) => {
        const option = options.find((entry) => entry === next);
        if (option) onSelect(option);
      },
      taken: takenQualifier !== null,
    });

    const groups: ReferenceFilterGroup[] = source === "repository"
      ? [
          group(t("references.picker.filter.group.status"), repository.state, REPOSITORY_STATES[browser.repositoryKind], (option) => t(REPOSITORY_STATE_LABEL_KEYS[option]), (option) => browser.selectRepositoryFilter({ state: option }), stateQualifier),
          group(t("references.picker.filter.group.people"), repository.people, REPOSITORY_PEOPLE[browser.repositoryKind], (option) => t(REPOSITORY_PEOPLE_LABEL_KEYS[option]), (option) => browser.selectRepositoryFilter({ people: option }), peopleQualifier),
        ]
      : [
          ...(filters.saved ? [{
            label: t("references.picker.filter.group.saved"),
            value: saved,
            options: trackerSavedFilterOptions(browser.savedFilters, t("references.picker.filter.state.all")),
            onSelect: (next: string) => browser.selectTrackerFilter({ saved: next }),
            taken: false,
            searchable: true,
          }] : []),
          group(t("references.picker.filter.group.status"), state, trackerDescriptor.stateFilters, (option) => trackerStateFilterLabel(option, t), (option) => browser.selectTrackerFilter({ state: option })),
          ...(filters.people ? [group(t("references.picker.filter.group.people"), people, TRACKER_PEOPLE_FILTERS, (option) => t(TRACKER_PEOPLE_LABEL_KEYS[option]), (option) => browser.selectTrackerFilter({ people: option }))] : []),
          ...(filters.priority ? [group(t("references.picker.filter.group.priority"), priority, TRACKER_PRIORITY_FILTERS, (option) => t(TRACKER_PRIORITY_LABEL_KEYS[option]), (option) => browser.selectTrackerFilter({ priority: option }))] : []),
        ];
    const labelSection: ReferenceFilterLabelSection | null = labelsAvailable
      ? {
          kind: "provider",
          directory: browser.directory,
          applied: shownLabels,
          onChange: (labels: string[]) => browser.selectRepositoryFilter({ labels: (props.normalizeLabelFilter ?? normalizeLabelFilter)(labels) }),
        }
      : null;

    return {
      title: filterLabel,
      summary,
      groups,
      labelSection,
      ariaLabel: appliedNames ? `${filterLabel}: ${appliedNames}` : filterLabel,
      triggerTitle: title,
    };
  });

  return (
    <ReferenceFilterPanel
      title={filter().title}
      summary={filter().summary}
      groups={filter().groups}
      labelSection={filter().labelSection}
      appearance="full"
      mobile={props.browser.isMobile}
      ariaLabel={filter().ariaLabel}
      triggerTitle={filter().triggerTitle}
      readProviderLabels={props.browser.readProviderLabels}
    />
  );
}

export type ReferenceBrowserKeyEvent = { key: string; shiftKey: boolean; preventDefault: () => void };

export type ReferenceBrowserSearchProps = {
  browser: ReferenceBrowserView;
  onKeyDown?: (event: ReferenceBrowserKeyEvent) => void;
  inputRef?: (node: InputRef) => void;
  autoFocus?: boolean;
  captureEscape?: boolean;
  trailing?: JSX.Element;
  normalizeLabelFilter?: (labels: string[]) => string[];
  testID?: string;
};

export function ReferenceBrowserSearch(props: ReferenceBrowserSearchProps) {
  const browser = () => props.browser;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const tracked = () => browser().source !== "repository";
  const discussions = () => !tracked() && browser().repositoryKind === "discussion";
  const placeholder = () =>
    t(tracked() ? "references.picker.search.tracker" : discussions() ? "references.picker.search.discussions" : `references.picker.search.${browser().term}`);
  const shortPlaceholder = () =>
    t(tracked() ? "references.picker.search.mobile.tracker" : discussions() ? "references.picker.search.mobile.discussions" : `references.picker.search.mobile.${browser().term}`);
  const advancedHint = () =>
    browser().source === "repository" && !discussions() && browser().descriptor.features.advancedSearch ? ` · ${t("references.picker.search.advancedHint")}` : "";
  let input: InputRef | undefined;
  const focused = signal(false);
  const closeLayer = InputEscapeAction();
  const closesLayer = () => closeLayer !== null && !props.captureEscape;
  const key = (name: string, shiftKey = false) => props.onKeyDown?.({ key: name, shiftKey, preventDefault: () => undefined });
  effect(() => {
    if (!focused() || !props.onKeyDown) return;
    const navigation = keymap.bind({
      up: () => key("ArrowUp"),
      down: () => key("ArrowDown"),
      "ctrl+p": () => key("ArrowUp"),
      "ctrl+n": () => key("ArrowDown"),
      "shift+enter": () => key("Enter", true),
    }, { forFocus: true, when: "always", repeat: true });
    const escape = closesLayer() ? null : keymap.bind("escape", () => key("Escape"), { forFocus: true, when: "always", passThrough: !props.captureEscape });
    return () => { navigation(); escape?.(); };
  });

  return (
    <View testID={props.testID} class={cx("flex-row items-center gap-2", !browser().isMobile && "min-w-[14rem] flex-1")}>
      <View class="relative min-w-0 flex-1" tooltip={rowTooltip(placeholder() + advancedHint())}>
        <Input
          testID={part("input")}
          autoFocus={!browser().isMobile && props.autoFocus !== false}
          value={browser().query}
          onChange={(value) => browser().setQuery(value)}
          onSubmit={() => key("Enter")}
          onEscape={closesLayer() ? () => { key("Escape"); closeLayer?.(); } : undefined}
          onKeyPress={(event) => { if (event.key !== "Enter") key(event.key); }}
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          inputRef={(ref) => {
            input = ref;
            props.inputRef?.(ref);
          }}
          placeholder={browser().isMobile ? shortPlaceholder() : placeholder() + advancedHint()}
          label={placeholder()}
          size={browser().isMobile ? "default" : "compact"}
          bare={browser().isMobile}
          inputClass={browser().isMobile ? "text-[16px] leading-[23px]" : undefined}
          class={cx("w-full pe-14", browser().isMobile ? "h-9 rounded-none bg-transparent ps-8 pe-0" : "ps-8")}
        />
        <View class="pointer-events-none absolute start-2.5 top-0 bottom-0 justify-center">
          <Icon name="search" class={cx("text-muted-foreground", browser().isMobile ? "size-3.5" : "size-4")} />
        </View>
        <View class="absolute end-1.5 top-0 bottom-0 flex-row items-center gap-1">
          {browser().list.refreshing && browser().list.status !== "loading" ? (
            <Icon name="loader-4" class="size-3.5 animate-spin text-muted-foreground" />
          ) : null}
          {browser().query ? (
            <View
              testID={part("clear")}
              role="button"
              accessibilityLabel={t("references.picker.actions.clearSearch")}
              tooltip={rowTooltip(t("references.picker.actions.clearSearch"))}
              class="size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
              onPress={() => {
                browser().setQuery("");
                input?.focus();
              }}
            >
              <Icon name="close" class="size-3.5" />
            </View>
          ) : null}
        </View>
      </View>
      <ReferenceFilterMenu browser={browser()} normalizeLabelFilter={props.normalizeLabelFilter} />
      {props.trailing}
    </View>
  );
}

export type ReferenceBrowserRowSelection = {
  checked: boolean | null;
  diffIncluded: boolean;
  onToggle: () => void;
};

export type ReferenceBrowserListProps = {
  browser: ReferenceBrowserView;
  label: string;
  multiselectable: boolean;
  onOpenSettings: () => void;
  rowSelection?: (item: ReferencePickerItem, key: string) => ReferenceBrowserRowSelection;
  onActivate?: (item: ReferencePickerItem) => void;
  onShow?: () => void;
  notice?: JSX.Element;
  testID?: string;
};

function Sentinel(props: { list: ReferenceBrowserListView; count: number; testID?: string }) {
  effect(() => {
    const list = props.list;
    void props.count;
    if (!list.hasMore || list.loadingMore || list.error) return;
    list.loadMore();
  });
  return (
    <View testID={props.testID} class="flex-row justify-center py-3">
      {props.list.loadingMore ? <Icon name="loader-4" class="size-4 animate-spin text-muted-foreground" /> : null}
    </View>
  );
}

export function ReferenceBrowserList(props: ReferenceBrowserListProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const centered = (children: JSX.Element) => (
    <View testID={part("state")} class={`h-full grow ${touchType() ? "" : "min-h-[12rem]"} flex-col items-center justify-center gap-3 px-6 py-10 text-muted-foreground ${META}`}>
      {children}
    </View>
  );

  const emptyText = () => {
    const browser = props.browser;
    if (browser.debouncedQuery.trim()) return t("references.picker.empty.search");
    if (browser.tracker) return t("references.picker.empty.tracker");
    if (browser.repositoryKind === "issue") return t("references.picker.empty.issues");
    if (browser.repositoryKind === "discussion") return t("references.picker.empty.discussions");
    return t(NO_PULLS_KEYS[browser.term]);
  };

  const pullStatus = (item: ReferencePickerItem) => {
    if (item.source !== "repository") return null;
    const state = props.browser.pullStatusOf(item.reference, item.directory);
    return state.status === "ready" ? state.value : null;
  };

  return () => {
    const browser = props.browser;
    const { source, sourceStatus, list, items, term, descriptor, isMobile, directory, tracker } = browser;
    if (sourceStatus === "unsupported") return centered(<Text class="text-center">{t("references.picker.empty.unsupported")}</Text>);
    if (sourceStatus === "disconnected" || list.unavailable === "disconnected") {
      return centered(
        <>
          <Text class="text-center">
            {tracker
              ? t("references.picker.empty.tracker.notConnected", { provider: browser.trackerDescriptor.name })
              : t(`references.picker.empty.notConnected.${term}`, { provider: descriptor.label })}
          </Text>
          <Button testID={part("open-settings")} size="sm" variant="outline" onPress={props.onOpenSettings} label={t("references.picker.actions.openSettings")} />
        </>,
      );
    }
    if (source === "repository" && !directory) return centered(<Text class="text-center">{t("references.picker.empty.noProject")}</Text>);
    if (list.unavailable === "no-repo") {
      return (
        <>
          {props.notice}
          {centered(<Text class="text-center">{t("references.picker.empty.noRepo")}</Text>)}
        </>
      );
    }
    if (list.status === "loading") {
      return centered(
        <View class="flex-row items-center gap-2">
          <Icon name="loader-4" class="size-4 animate-spin" />
          <Text>{t("references.picker.loading")}</Text>
        </View>,
      );
    }
    if (list.status === "error") {
      return centered(
        <>
          <Text class="text-center text-status-error-text">{t("references.picker.error.load", { error: oneLine(list.error ?? "") })}</Text>
          <Button testID={part("retry")} size="sm" variant="outline" onPress={list.retry} label={t("references.picker.actions.retry")} />
        </>,
      );
    }
    return (
      <>
        {props.notice}
        <View testID={part("listbox")} role="list" accessibilityLabel={props.label} class="flex-col gap-1 p-1.5">
          {list.error ? (
            <View testID={part("refresh-error")} class="mb-1 flex-row items-center gap-2 rounded-lg bg-status-error-background px-2.5 py-1.5">
              <Text class={`min-w-0 flex-1 text-status-error-text ${META}`}>{t("references.picker.error.refresh", { error: oneLine(list.error) })}</Text>
              <Button size="xs" variant="ghost" onPress={list.retry} label={t("references.picker.actions.retry")} />
            </View>
          ) : null}
          {items.length === 0 && !list.hasMore ? centered(<Text class="text-center">{emptyText()}</Text>) : null}
          {items.map((item) => {
            const key = referencePickerItemKey(item);
            const selection = props.rowSelection?.(item, key) ?? null;
            return (
              <ReferencePickerRow
                testID={part(`row-${key}`)}
                item={item}
                mobile={isMobile}
                pullStatus={pullStatus(item)}
                showRepository={browser.across}
                highlighted={!isMobile && key === browser.effectiveHighlightKey}
                checked={selection?.checked ?? null}
                diffIncluded={selection?.diffIncluded ?? false}
                now={browser.now}
                onHighlight={() => {
                  browser.showItem(key);
                  props.onShow?.();
                }}
                onToggle={() => selection?.onToggle()}
                onActivate={() => props.onActivate?.(item)}
              />
            );
          })}
          {list.hasMore ? <Sentinel testID={part("sentinel")} list={list} count={items.length} /> : null}
        </View>
      </>
    );
  };
}
