import { cleanup, computed, createAnimatedValue, effect, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX, ScrollRef } from "nsh";

import { referencePickerItemKey } from "@/components/references/referencePickerItems";
import type { ReferencePickerSelection } from "@/components/references/referencePickerItems";
import type { ReferenceBrowser } from "@/components/references/useReferenceBrowser";
import type { ProjectEntry, RepositoryReferenceKind, TrackerDescriptor } from "@/lib/api/types";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { DROPDOWN_TRIGGER_FILL } from "./dropdown-trigger/dropdown-trigger";
import { HairlineLight, HairlineRing } from "./edge";
import { edgePress } from "./edge-press";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { NewWorktreeDialog } from "./new-worktree-dialog";
import { ReferenceBrowserList, ReferenceBrowserSearch } from "./reference-browser";
import type { ReferenceBrowserKeyEvent } from "./reference-browser";
import { ReferencePreview } from "./reference-preview";
import { forgetScroll, ScrollableOverlay } from "./scrollable-overlay";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { SourceBoardAcrossNote } from "./source-board-across-note";
import { SourceBoardActions, SourceBoardPullLinks, SourceBoardReviewDraft, SourceBoardStateMenuItems } from "./source-board-actions";
import { SourceBoardChecksDialog } from "./source-board-checks-dialog";
import { SourceBoardAssignees, SourceBoardLabels, SourceBoardReviewerPicker } from "./source-board-meta-editors";
import { SourceBoardContainerPicker, SourceBoardProjectPicker, SourceBoardRepositoryPicker } from "./source-board-pickers";
import { SourceBoardReply, SourceBoardTrackerReply } from "./source-board-reply";
import { SourceBoardTrackerStatus } from "./source-board-tracker-status";
import { Tooltip } from "./tooltip";
import { PageRoot } from "../web/page/page-root";

type Tab = "repository" | `tracker:${string}`;
type Kind = RepositoryReferenceKind | `tracker:${string}`;
type Project = Pick<ProjectEntry, "id" | "path">;
type WorktreeRequest = { project: Project; selection?: ReferencePickerSelection; onTopOf?: string };
export type SourceBoardWorktreeDialogProps = Pick<Parameters<typeof NewWorktreeDialog>[0],
  "open" | "project" | "initialSelection" | "initialSourceBranch" | "onOpenChange" | "onWorktreeCreated"
>;
type TrackerFocus = { provider: string; instance: string; identifier: string; url: string };
export type SourceBoardBrowser = Omit<ReferenceBrowser, "handleNavigationKey" | "searchRef"> & {
  handleNavigationKey: (event: ReferenceBrowserKeyEvent) => void;
  readProviderLabels?: boolean;
};
type Browser = SourceBoardBrowser;
type Preview = Omit<Parameters<typeof ReferencePreview>[0], "purpose" | "pinned" | "includeDiff" | "onIncludeDiffChange" | "footer" | "trackerStateControl" | "stateMenu" | "labelsControl" | "assigneesControl" | "reviewersControl" | "reply" | "pullLinks" | "onOpenChecks">;
type Controls = {
  actions?: Omit<Parameters<typeof SourceBoardActions>[0], "onStartWorktree" | "onStartOnTop" | "onLeave" | "startIn">;
  startIn?: { project: ProjectEntry; onSelect: (project: string) => void };
  checks?: Omit<Parameters<typeof SourceBoardChecksDialog>[0], "open" | "onOpenChange">;
  trackerStatus?: Parameters<typeof SourceBoardTrackerStatus>[0];
  stateMenu?: Parameters<typeof SourceBoardStateMenuItems>[0];
  labels?: Parameters<typeof SourceBoardLabels>[0];
  assignees?: Parameters<typeof SourceBoardAssignees>[0];
  reviewers?: Parameters<typeof SourceBoardReviewerPicker>[0];
  reviewDraft?: Parameters<typeof SourceBoardReviewDraft>[0];
  reply?: Parameters<typeof SourceBoardReply>[0];
  trackerReply?: Parameters<typeof SourceBoardTrackerReply>[0];
  pullLinks?: Parameters<typeof SourceBoardPullLinks>[0];
};
type ActiveBoard = {
  scopeKey: string;
  tab: Tab;
  browser: Browser;
  preview: Preview;
  previewLabel?: string;
  controls?: Controls;
  canStartOnTop?: boolean;
  pinnedDiscoveryFailed?: boolean;
  retryPinnedDiscovery?: () => void;
  refreshList?: () => Promise<void>;
};
export type BoardPreviewSource = Pick<ActiveBoard, "preview" | "controls" | "canStartOnTop"> & { browser: Pick<Browser, "previewKey"> };
export type SourceBoardProps = {
  open?: boolean;
  testID?: string;
  initialWidth?: number;
  dir?: "ltr" | "rtl";
  listWidth?: number | null;
  onListWidthChange?: (width: number) => void;
  onScreenChange?: (open: boolean) => void;
  onLeave?: () => void;
  onClose?: () => void;
  onOpenSettings?: () => void;
  onSearchRef?: (ref: InputRef) => void;
  onWorktreeCreated?: (path: string) => void;
  renderWorktreeDialog?: (props: SourceBoardWorktreeDialogProps) => JSX.Element;
  projects?: ProjectEntry[];
  project?: ProjectEntry | null;
  onSelectProject?: (project: string) => void;
  repository?: {
    status: "ready" | "failed" | "pending";
    root: string | null;
    directory: string | null;
    repositories: readonly string[];
    all: boolean;
    allAvailable: boolean;
    choosable: boolean;
    discoveryFailed?: boolean;
    retry?: () => void;
  };
  repositoryTabs?: { term: Browser["term"]; discussions: boolean };
  onSelectRepository?: (path: string | null) => void;
  trackerTabs?: readonly (TrackerDescriptor & { icon: IconName })[];
  trackersPending?: boolean;
  container?: {
    entries: Parameters<typeof SourceBoardContainerPicker>[0]["containers"];
    selected: string | null;
    onSelect: (id: string | null) => void;
  } & Pick<Parameters<typeof SourceBoardContainerPicker>[0], "projectMapping" | "multipleAccounts" | "connectedAccounts" | "activateAccount">;
  onSelectKind?: (kind: Kind) => void;
  trackerFocus?: TrackerFocus | null;
  readFocusedTrackerItem?: (focus: TrackerFocus) => Promise<Browser["previewItem"]>;
  onTrackerFocusTaken?: (focus: TrackerFocus) => void;
  active?: ActiveBoard | null;
};

const BOARD_BREAKPOINT = 960;
const MIN_LIST = 280;
const MAX_FRACTION = 0.6;
const KIND_ICONS = { issue: "record-circle", pull: "git-pull-request", discussion: "discuss" } as const;
const PULL_KEYS = {
  pullRequest: "references.picker.tab.pulls",
  mergeRequest: "references.picker.tab.mergeRequests",
  change: "references.picker.tab.changes",
} as const;
const NOOP = () => undefined;
const META = "text-[12.5px] leading-[18px]";
const DISCOVERY_TEXT = `${META} max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]`;
const trackerOf = (tab: Tab | undefined) => tab?.startsWith("tracker:") ? tab.slice(8) : null;
const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;

function MobileBoardHeader(props: { id?: string; onBack?: () => void; onClose?: () => void; children?: JSX.Element }) {
  const hasAction = computed(() => Boolean(props.onBack ?? props.onClose));
  return <View role="header" class="h-14 shrink-0 flex-row items-center gap-2 border-b border-edge px-2">
    {hasAction() ? <View
      testID={part(props.id, props.onBack ? "back" : "close")}
      role="button"
      accessibilityLabel={t(props.onBack ? "references.picker.actions.back" : "mobile.surface.closeAria")}
      onPress={() => (props.onBack ?? props.onClose)?.()}
      class="size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:bg-interactive-hover"
    ><Icon name={props.onBack ? "arrow-left" : "close"} class="size-5" /></View> : null}
    <View class="min-w-0 flex-1 flex-row items-center">{props.children}</View>
  </View>;
}

function Scope(props: { board: SourceBoardProps; tracker: string | null; mobile: boolean; projectOnly?: boolean }) {
  const showProject = computed(() => !props.tracker || !props.board.repositoryTabs);
  const container = () => props.board.container;
  const project = boardSlot(() => showProject() ? props.board.project : null, (selected) => (
    <SourceBoardProjectPicker
      projects={props.board.projects ?? []} selected={selected()} onSelect={props.board.onSelectProject ?? NOOP}
      ariaLabel={t("sourceBoard.project.label")} size="toolbar" sheet={props.mobile}
    />
  ));
  const repository = boardSlot(() => {
    const current = props.board.repository;
    return showProject() && current?.root && current.directory && current.choosable
      ? { ...current, root: current.root, directory: current.directory } : null;
  }, (current) => (
    <SourceBoardRepositoryPicker
      repositories={current().repositories} selected={current().all ? null : current().directory}
      root={current().root} allAvailable={current().allAvailable} onSelect={props.board.onSelectRepository ?? NOOP} sheet={props.mobile}
    />
  ));
  const pinContainerReset = () => {
    const onSelect = container()?.onSelect;
    return () => onSelect?.(null);
  };
  return <>
    {project()}
    {repository()}
    {() => {
      const tracker = props.tracker;
      return tracker && !props.projectOnly ? <SourceBoardContainerPicker
        provider={tracker} containers={container()?.entries ?? []} selectedContainerId={container()?.selected ?? null}
        projectMapping={container()?.projectMapping} multipleAccounts={container()?.multipleAccounts}
        connectedAccounts={container()?.connectedAccounts} activateAccount={container()?.activateAccount}
        onSelectContainer={container()?.onSelect ?? NOOP} onAccountSwitched={pinContainerReset()}
      /> : null;
    }}
  </>;
}

function Discovery(props: { board: SourceBoardProps; banner?: boolean }) {
  return () => {
    const board = props.board;
    const status = board.repository?.status ?? "ready";
    const missing = status === "ready" && !board.trackersPending && !props.banner;
    const retry = status === "failed" || props.banner;
    const label = retry ? t("gitView.empty.discoverFailed") : status === "pending" ? t("gitView.empty.discoveringRepositories") : null;
    return <View
      testID={part(board.testID, props.banner ? "discovery-banner" : "discovery")}
      accessibilityLiveRegion="polite"
      class={props.banner
        ? `shrink-0 flex-row items-center gap-2 px-3 py-2 text-muted-foreground ${DISCOVERY_TEXT}`
        : `flex-1 items-center justify-center gap-3 px-6 text-muted-foreground ${DISCOVERY_TEXT}`}
    >
      {missing ? <>
        <Text class="text-center">{t(board.projects?.length ? "sourceBoard.empty.noSource" : "sourceBoard.empty.noProjects")}</Text>
        {board.projects?.length ? <Button testID={part(board.testID, "settings")} size="sm" variant="outline" label={t("references.picker.actions.openSettings")} onPress={board.onOpenSettings} /> : null}
      </> : <>
        {!retry ? <Icon name="loader-4" class="size-5 animate-spin" /> : null}
        {label ? <Text class="text-center">{label}</Text> : null}
        {retry ? <Button testID={part(board.testID, "retry")} size="sm" variant="outline" onPress={board.repository?.retry}>
          {!props.banner ? <Icon name="refresh" class="size-3.5" /> : null}
          <Text>{t("gitView.empty.retryDiscovery")}</Text>
        </Button> : null}
      </>}
    </View>;
  };
}

function ResizeHandle(props: { id?: string; width: () => number; rtl: boolean; change: (width: number) => void }) {
  const drag = createAnimatedValue(0);
  const active = signal(false);
  let timer: ReturnType<typeof setInterval> | undefined;
  let start = 0;
  let dragToken = 0;
  const delta = (x: number) => props.rtl ? -x : x;
  const stop = () => {
    dragToken += 1;
    clearInterval(timer);
    timer = undefined;
    active.set(false);
  };
  cleanup(stop);
  return <View {...edgePress} class="absolute inset-y-0 -start-1.5 z-10 w-[0.8125rem]">
    <View
      testID={props.id}
      {...edgePress}
      role="adjustable"
      focusable
      accessibilityLabel={t("sourceBoard.list.resize")}
      accessibilityValue={{ now: props.width() }}
      captureKeys={["ArrowLeft", "ArrowRight", "Shift+ArrowLeft", "Shift+ArrowRight"]}
      onKeyDown={({ key, modifiers }) => {
        if (key !== "ArrowLeft" && key !== "ArrowRight") return;
        const step = modifiers.shift ? 40 : 10;
        props.change(props.width() + delta(key === "ArrowLeft" ? -step : step));
      }}
      pan={{ x: drag }}
      onPanStart={() => {
        stop();
        const token = dragToken;
        start = props.width();
        drag.set(0);
        active.set(true);
        timer = setInterval(() => {
          void drag.getValue().then((value) => {
            if (token === dragToken) props.change(start + delta(value));
          });
        }, 16);
      }}
      onPanEnd={({ translation, cancelled }) => {
        stop();
        if (!cancelled) props.change(start + delta(translation.x));
      }}
      style={{ cursor: "col-resize" }}
      class="absolute inset-0 items-center group"
    >
      <View class={`h-full w-px group-hover:bg-interactive-selection group-focus-visible:bg-interactive-selection ${active() ? "bg-interactive-selection" : "bg-edge"}`} />
    </View>
  </View>;
}

function boardSlot<T extends object>(read: () => T | null | undefined, render: (value: () => T) => JSX.Element) {
  const values = computed(() => {
    const value = read();
    return value ? [value] : [];
  });
  const present = computed(() => values().length > 0);
  const node = <Each of={values()} key={() => "present"}>{(value) => render(value)}</Each>;
  return () => present() ? node : undefined;
}

function PinnedDiscoveryError(props: { retry?: () => void }) {
  return <View accessibilityLiveRegion="polite" class={`items-center justify-center gap-3 p-4 text-muted-foreground ${DISCOVERY_TEXT}`}>
    <Text class="text-center">{t("gitView.empty.discoverFailed")}</Text>
    <Button size="sm" variant="outline" label={t("gitView.empty.retryDiscovery")} onPress={props.retry} />
  </View>;
}

export function BoardPreview(props: {
  board: Pick<SourceBoardProps, "projects" | "onLeave" | "testID">;
  active: BoardPreviewSource;
  mobile: boolean;
  onOpenChecks: (key: string) => void;
  onStartWorktree: (request: WorktreeRequest) => void;
}) {
  const preview = () => props.active.preview;
  const controls = () => props.active.controls;
  const previewKey = computed(() => props.active.browser.previewKey);
  const hasChecks = computed(() => Boolean(controls()?.checks && previewKey()));
  const startIn = boardSlot(() => controls()?.startIn, (choice) => (
    <View class={`min-w-0 flex-row items-center gap-1 ${META} max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground`}>
      <Text>{t("sourceBoard.tracker.startIn")}</Text>
      <SourceBoardProjectPicker projects={props.board.projects ?? []} selected={choice().project}
        onSelect={choice().onSelect} ariaLabel={t("sourceBoard.tracker.startIn")} size="inline" sheet={props.mobile}
      />
    </View>
  ));
  const canStartOnTop = computed(() => Boolean(props.active.canStartOnTop && controls()?.actions?.project));
  const footer = boardSlot(() => controls()?.actions, (actions) => (
    <SourceBoardActions
      item={actions().item} project={actions().project} context={actions().context} onChanged={actions().onChanged}
      worktreeAvailable={actions().worktreeAvailable} stack={actions().stack}
      submitRequirements={actions().submitRequirements} submitRequirementsUnreadable={actions().submitRequirementsUnreadable}
      mergeable={actions().mergeable} branchWriteAccess={actions().branchWriteAccess} runtime={actions().runtime}
      busy={actions().busy} liveMerge={actions().liveMerge} capabilities={actions().capabilities}
      currentSessionTitle={actions().currentSessionTitle} testID={actions().testID}
      onStartWorktree={(project, selection) => props.onStartWorktree({ project, selection })}
      onStartOnTop={canStartOnTop() ? (pull) => {
        const project = actions().project;
        if (project) props.onStartWorktree({ project, onTopOf: pull.head });
      } : undefined}
      onLeave={props.board.onLeave} startIn={startIn() ?? null}
    />
  ));
  const trackerState = boardSlot(() => controls()?.trackerStatus, (status) => (
    <SourceBoardTrackerStatus item={status().item} onChanged={status().onChanged} tracker={status().tracker}
      stateUpdate={status().stateUpdate} compareNames={status().compareNames} testID={status().testID}
    />
  ));
  const stateMenu = boardSlot(() => controls()?.stateMenu, (menu) => (
    <SourceBoardStateMenuItems item={menu().item} context={menu().context} writeAccess={menu().writeAccess}
      onChanged={menu().onChanged} runtime={menu().runtime} capabilities={menu().capabilities} testID={menu().testID}
    />
  ));
  const labels = boardSlot(() => controls()?.labels, (editor) => (
    <SourceBoardLabels reference={editor().reference} context={editor().context}
      onWritten={editor().onWritten} onChanged={editor().onChanged} sourceControl={editor().sourceControl}
      descriptor={editor().descriptor} newMutationKey={editor().newMutationKey} testID={editor().testID}
    />
  ));
  const assignees = boardSlot(() => controls()?.assignees, (editor) => (
    <SourceBoardAssignees issue={editor().issue} detail={editor().detail} writeAccess={editor().writeAccess}
      context={editor().context} onChanged={editor().onChanged} sheet={props.mobile}
      assigneeCandidates={editor().assigneeCandidates} onAssigneeCandidates={editor().onAssigneeCandidates}
      sourceControl={editor().sourceControl} descriptor={editor().descriptor} newMutationKey={editor().newMutationKey} testID={editor().testID}
    />
  ));
  const reviewDraft = boardSlot(() => controls()?.reviewDraft, (draft) => (
    <SourceBoardReviewDraft pull={draft().pull} project={draft().project} repository={draft().repository}
      context={draft().context} projectOwnsDirectory={draft().projectOwnsDirectory} currentDirectory={draft().currentDirectory}
      onLeave={props.board.onLeave} revision={draft().revision} writeAccess={draft().writeAccess} openPull={draft().openPull}
      diffServing={draft().diffServing} mobile={draft().mobile} draftCount={draft().draftCount} draftAuthor={draft().draftAuthor} testID={draft().testID}
    />
  ));
  const reviewers = boardSlot(() => controls()?.reviewers, (editor) => (
    <View class="flex-row flex-wrap items-center gap-2">
      <SourceBoardReviewerPicker pull={editor().pull} detail={editor().detail} context={editor().context}
        onChanged={editor().onChanged} sourceControl={editor().sourceControl} descriptor={editor().descriptor}
        newMutationKey={editor().newMutationKey} testID={editor().testID}
      />
      {reviewDraft()}
    </View>
  ));
  const trackerReply = boardSlot(() => controls()?.trackerReply, (reply) => (
    <SourceBoardTrackerReply item={reply().item} descriptor={reply().descriptor} onRefresh={reply().onRefresh}
      account={reply().account} commentCreate={reply().commentCreate} drafts={reply().drafts} shortcut={reply().shortcut} testID={reply().testID}
    />
  ));
  const repositoryReply = boardSlot(() => controls()?.trackerReply ? undefined : controls()?.reply, (reply) => (
    <SourceBoardReply reference={reply().reference} context={reply().context} onRefresh={reply().onRefresh}
      voteLabels={reply().voteLabels} onLatestRevision={reply().onLatestRevision} latestRevision={reply().latestRevision}
      sourceControl={reply().sourceControl} descriptor={reply().descriptor} commentShortcut={reply().commentShortcut}
      newMutationKey={reply().newMutationKey} testID={reply().testID}
    />
  ));
  const pullLinks = boardSlot(() => controls()?.pullLinks, (links) => (
    <SourceBoardPullLinks pull={links().pull} project={links().project} repository={links().repository}
      context={links().context} projectOwnsDirectory={links().projectOwnsDirectory} currentDirectory={links().currentDirectory}
      onLeave={props.board.onLeave} revision={links().revision} writeAccess={links().writeAccess} openPull={links().openPull}
      diffServing={links().diffServing} mobile={links().mobile} draftCount={links().draftCount} draftAuthor={links().draftAuthor} testID={links().testID}
    />
  ));
  const item = computed(() => preview().item);
  return <ReferencePreview item={item()} directory={preview().directory} pullStatus={preview().pullStatus}
    trackerDetail={preview().trackerDetail} repositoryDetail={preview().repositoryDetail} now={preview().now}
    commentAttachments={preview().commentAttachments} onOpenTrackerItem={preview().onOpenTrackerItem}
    onRefresh={preview().onRefresh} threadActions={preview().threadActions} reviewWrites={preview().reviewWrites}
    baseChange={preview().baseChange} commentActions={preview().commentActions} onOpenStackLayer={preview().onOpenStackLayer}
    revisionChoice={preview().revisionChoice} onSaveText={preview().onSaveText} sourceControlProvider={preview().sourceControlProvider}
    trackerDescriptor={preview().trackerDescriptor} display={preview().display} onDisplayChange={preview().onDisplayChange}
    repositoryReadContext={preview().repositoryReadContext} rewriteMarkdown={preview().rewriteMarkdown}
    referenceLinks={preview().referenceLinks} onOpenLink={preview().onOpenLink} textDraft={preview().textDraft} onTextDraftChange={preview().onTextDraftChange}
    footer={footer()} purpose="attach" pinned={!props.mobile}
    includeDiff={false} onIncludeDiffChange={NOOP} testID={part(props.board.testID, "preview")}
    onOpenChecks={hasChecks() ? () => {
      const key = previewKey();
      if (key) props.onOpenChecks(key);
    } : undefined}
    trackerStateControl={trackerState()} stateMenu={stateMenu()} labelsControl={labels()} assigneesControl={assignees()}
    reviewersControl={reviewers()} reply={trackerReply() ?? repositoryReply()} pullLinks={pullLinks()}
  />;
}

export function boardChecksDialog(active: () => BoardPreviewSource, checksOpen: () => boolean, onOpenChange: (open: boolean) => void) {
  return boardSlot(() => active().controls?.checks, (dialog) => {
    const pull = computed(() => dialog().pull);
    const context = computed(() => dialog().context);
    const ensure = computed(() => dialog().ensure);
    const scheduleRefresh = computed(() => dialog().scheduleRefresh);
    return <SourceBoardChecksDialog
      pull={pull()} context={context()} onAttachFailed={dialog().onAttachFailed} descriptor={dialog().descriptor}
      entry={dialog().entry} ensure={ensure()} scheduleRefresh={scheduleRefresh()} testID={dialog().testID}
      open={checksOpen()} onOpenChange={onOpenChange}
    />;
  });
}

function BoardBody(props: { board: SourceBoardProps; active: ActiveBoard; mobile: boolean; searchRef: (ref: InputRef) => void }) {
  const measuredWidth = signal<number | null>(null);
  const listOpen = signal(false);
  const listWidth = signal<number | null>(null);
  const measuredList = signal(0);
  const refreshing = signal(false);
  const checks = signal<string | null>(null);
  const worktree = signal<WorktreeRequest | null>(null);
  let generation = 0;
  cleanup(() => { generation += 1; });
  effect(() => {
    const pending = props.board.trackerFocus;
    const read = props.board.readFocusedTrackerItem;
    const active = props.active;
    if (!pending || !read || trackerOf(active.tab) !== pending.provider) return;
    const token = ++generation;
    const { tab } = active;
    untracked(() => {
      active.browser.setQuery("");
      props.board.onTrackerFocusTaken?.(pending);
      const fallback = () => {
        if (token === generation && props.active.tab === tab) props.active.browser.setQuery(pending.url);
      };
      void read(pending).then((item) => {
        if (token !== generation || props.active.tab !== tab) return;
        if (item?.source === "tracker" && item.provider === pending.provider && item.item.instance === pending.instance) props.active.browser.openItem(item);
        else fallback();
      }, fallback);
    });
  });

  const WorktreeDialog = untracked(() => props.board.renderWorktreeDialog) ?? NewWorktreeDialog;
  const worktreeDialog = (
    <WorktreeDialog open={worktree() !== null} project={worktree()?.project} initialSelection={worktree()?.selection} initialSourceBranch={worktree()?.onTopOf}
      onOpenChange={(open: boolean) => { if (!open) worktree.set(null); }}
      onWorktreeCreated={(path: string) => { props.board.onWorktreeCreated?.(path); props.board.onLeave?.(); }}
    />
  );

  const browser = () => props.active.browser;
  const tab = computed(() => props.active.tab);
  const tracker = computed(() => trackerOf(tab()));
  const width = () => measuredWidth() ?? props.board.initialWidth ?? BOARD_BREAKPOINT;
  const narrow = computed(() => !props.mobile && width() < BOARD_BREAKPOINT);
  const dropdown = computed(() => narrow() && listOpen());
  const isPreview = computed(() => props.mobile && Boolean(browser().mobilePreviewKey && browser().previewItem));
  const discoveryFailed = computed(() => Boolean(props.active.pinnedDiscoveryFailed));
  const id = (name: string) => part(props.board.testID, name);
  const label = () => props.active.previewLabel ?? t("sourceBoard.list.choose");
  const rtl = () => (props.board.dir ?? direction()) === "rtl";
  const updateWidth = (next: number) => {
    const currentWidth = width();
    const measured = measuredList() || (listWidth() ?? props.board.listWidth ?? currentWidth * 5 / 12);
    const clamped = Math.min(Math.max(MIN_LIST, currentWidth * MAX_FRACTION), Math.max(MIN_LIST, next));
    if (Math.abs(measured - clamped) < 0.1 && listWidth() === clamped) return;
    listWidth.set(clamped);
    props.board.onListWidthChange?.(clamped);
  };
  const refresh = async () => {
    if (refreshing()) return;
    refreshing.set(true);
    try {
      const active = props.active;
      await (active.refreshList ? active.refreshList() : active.browser.list.retry());
    } finally { refreshing.set(false); }
  };
  const refreshLabel = computed(() => t("sourceBoard.list.refresh"));
  const search = () => <ReferenceBrowserSearch browser={browser()} inputRef={props.searchRef} testID={id("search")}
    trailing={<Tooltip content={refreshLabel()}>
      <Button testID={id("refresh")} size="sm" variant="outline" class={`px-0 ${props.mobile ? "size-9" : "size-7"}`}
        accessibilityLabel={refreshLabel()} disabled={refreshing()} onPress={() => void refresh()}
      ><Icon name="refresh" class={`size-4 ${refreshing() ? "animate-spin" : ""}`} /></Button>
    </Tooltip>}
    autoFocus={props.board.open} captureEscape={dropdown()} onKeyDown={(event: ReferenceBrowserKeyEvent) => {
      if (narrow()) {
        if (event.key === "Enter" || event.key === "Escape") listOpen.set(false);
        else if (event.key.length === 1 || event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Backspace") listOpen.set(true);
      }
      browser().handleNavigationKey(event);
    }}
  />;
  const listTitle = () => tracker()
    ? t("sourceBoard.list.tracker", { provider: browser().trackerDescriptor.name })
    : t(`sourceBoard.list.repository.${browser().term}`, { provider: browser().descriptor.label });
  let listScroll: ScrollRef | undefined;
  let listedKind = browser().repositoryKind;
  const listMemory = computed(() => {
    const kind = browser().repositoryKind;
    const { scopeKey } = props.active;
    if (kind !== listedKind) {
      forgetScroll(scopeKey);
      queueMicrotask(() => listScroll?.scrollTo({ y: 0, animated: false }));
    }
    listedKind = kind;
    return scopeKey;
  });
  effect(() => { listMemory(); });
  const acrossRoot = computed(() => browser().across ? browser().directory : null);
  const list = () => <ReferenceBrowserList browser={browser()} label={listTitle()} multiselectable={false}
    onOpenSettings={props.board.onOpenSettings ?? NOOP} onShow={() => listOpen.set(false)}
    notice={(() => {
      const root = acrossRoot();
      return root ? <SourceBoardAcrossNote leftOut={browser().leftOut} root={root} askedProvider={browser().acrossProvider} /> : null;
    })()}
  />;
  const kindItems = () => {
    const repositoryTabs = props.board.repositoryTabs;
    return [
      ...(repositoryTabs ? [
        { id: "issue", label: t("references.picker.tab.issues"), icon: <Icon name={KIND_ICONS.issue} class="size-3.5" /> },
        { id: "pull", label: t(PULL_KEYS[repositoryTabs.term]), icon: <Icon name={KIND_ICONS.pull} class="size-3.5" /> },
        ...(repositoryTabs.discussions ? [{ id: "discussion", label: t("references.picker.tab.discussions"), icon: <Icon name={KIND_ICONS.discussion} class="size-3.5" /> }] : []),
      ] : []),
      ...(props.board.trackerTabs ?? []).map((entry) => ({ id: `tracker:${entry.id}`, label: entry.name, icon: <Icon name={entry.icon} class="size-3.5" /> })),
    ];
  };
  const tabs = () => <SortableTabsStrip
    items={kindItems()} activeId={tracker() ? tab() : browser().repositoryKind}
    label={t("sortableTabsStrip.aria.tabs")} closeLabel={(name) => name} variant="active-pill" layoutMode={props.mobile ? "fit" : "scrollable"}
    intrinsicWidth={!props.mobile} iconOnly={narrow()} direction={rtl() ? "rtl" : "ltr"} activePillButtonClass={props.mobile ? undefined : narrow() ? "px-2.5" : "px-3"}
    onSelect={(kind) => {
      if (kind.startsWith("tracker:")) props.board.onSelectKind?.(`tracker:${kind.slice(8)}`);
      else if (kind === "issue" || kind === "pull" || kind === "discussion") {
        if (tracker()) props.board.onSelectKind?.(kind);
        else browser().selectRepositoryKind(kind);
      }
    }}
  />;
  const previewEntries = computed(() => {
    const active = props.active;
    const item = active.preview.item;
    return [{ key: item ? referencePickerItemKey(item) : "", active }];
  });
  const preview = () => discoveryFailed()
    ? <PinnedDiscoveryError retry={props.active.retryPinnedDiscovery} />
    : <Each of={previewEntries()} key={(entry) => entry.key}>{(entry) => (
      <BoardPreview board={props.board} active={entry().active} mobile={props.mobile}
        onOpenChecks={(key) => checks.set(key)} onStartWorktree={(request) => worktree.set(request)}
      />
    )}</Each>;
  const previewKey = computed(() => browser().previewKey);
  const checksOpen = computed(() => checks() !== null && checks() === previewKey());
  const checksDialog = boardChecksDialog(() => props.active, checksOpen, (open) => checks.set(open ? previewKey() : null));
  const dialogs = <>{worktreeDialog}{checksDialog()}</>;
  const scope = () => <Scope board={props.board} tracker={tracker()} mobile={props.mobile} />;
  const toggleIcon = () => {
    const provider = tracker();
    return provider ? props.board.trackerTabs?.find(({ id }) => id === provider)?.icon ?? "record-circle" : KIND_ICONS[browser().repositoryKind];
  };
  const toggle = () => <View
    role="button" testID={id("toggle")} accessibilityLabel={t("sourceBoard.list.toggleAria", { item: label() })}
    accessibilityState={{ expanded: dropdown() }} onPress={() => listOpen.set(!listOpen())}
    class={`relative ${props.mobile ? "h-9 px-3" : "h-7 px-2.5"} shrink-0 flex-row items-center gap-1.5 rounded-[7px] ${FOCUS_FILL} ${dropdown() ? "bg-dropdown-trigger-bg-open" : DROPDOWN_TRIGGER_FILL}`}
  >
    <HairlineLight radius={7} />
    <HairlineRing radius={7} class="inset-ring-foreground/16 dark:inset-ring-foreground/14" />
    <Icon name={toggleIcon()} class="size-3.5 text-muted-foreground" />
    <Text class="text-[13.5px] leading-5 tabular-nums">{label()}</Text>
    <Icon name="arrow-down-s" class="size-4 text-muted-foreground opacity-70" />
  </View>;
  return () => {
    if (props.mobile) return <>
      {isPreview() ? <MobileBoardHeader id={props.board.testID} onBack={() => browser().closeMobilePreview()}>
        <Text class="truncate px-1 text-[13.5px] leading-5 tabular-nums text-foreground">{label()}</Text>
      </MobileBoardHeader> : <>
        <MobileBoardHeader id={props.board.testID} onClose={props.board.onClose}>{scope}</MobileBoardHeader>
        <View class="shrink-0 gap-2 border-b border-edge px-3 py-2">{tabs}{search}</View>
      </>}
      {() => !isPreview() && discoveryFailed() ? <PinnedDiscoveryError retry={props.active.retryPinnedDiscovery} /> : null}
      <ErrorBoundary><ScrollableOverlay ref={(ref) => { listScroll = ref; }} outerClass="min-h-0 flex-1" class={isPreview() ? "px-4 py-3" : undefined}
        contentClass={isPreview() ? undefined : "min-h-full"} disableHorizontal memoryKey={isPreview() ? undefined : listMemory()}
      >{isPreview() ? preview : list}</ScrollableOverlay></ErrorBoundary>
      {dialogs}
    </>;
    return <View testID={id("body")} class="min-h-0 flex-1 overflow-hidden" onLayout={({ bounds }) => {
      if (bounds.size.width > 0) measuredWidth.set(bounds.size.width);
    }}>
      <View class="shrink-0 flex-row flex-wrap items-center gap-2 border-b border-edge px-2 py-2.5">
        {tabs}{scope}{narrow() ? toggle : null}
        {narrow() ? <View class="min-w-[20rem] flex-1 flex-row">{search}</View> : search}
      </View>
      {narrow() ? <View class="relative min-h-0 flex-1">
        {preview}
        {() => dropdown() ? <>
          <View accessible={false} class="absolute inset-0 z-10" onPress={() => listOpen.set(false)} />
          <View testID={id("dropdown")} class="absolute inset-x-2 top-1 z-20 h-[28rem] max-h-[75%] overflow-hidden rounded-xl bg-popover">
            <ScrollableOverlay ref={(ref) => { listScroll = ref; }} outerClass="min-h-0 flex-1" contentClass="min-h-full" disableHorizontal>{list}</ScrollableOverlay>
          </View>
        </> : null}
      </View> : <View class="min-h-0 flex-1 flex-row">
        <View testID={id("list")} class="min-h-0 min-w-[280px] max-w-[60%] shrink-0" style={{ width: listWidth() ?? props.board.listWidth ?? "41.666%" }}
          onLayout={({ bounds }) => measuredList.set(bounds.size.width)}
        ><ScrollableOverlay ref={(ref) => { listScroll = ref; }} outerClass="h-full min-h-0" contentClass="min-h-full" disableHorizontal>{list}</ScrollableOverlay></View>
        <View class="relative w-px shrink-0 bg-edge">
          <ResizeHandle id={id("resize")} rtl={rtl()} width={() => listWidth() ?? (measuredList() || width() * 5 / 12)} change={updateWidth} />
        </View>
        <View class="min-h-0 min-w-0 flex-1">{preview}</View>
      </View>}
      {dialogs}
    </View>;
  };
}

function Board(props: { board: SourceBoardProps; mobile: boolean }) {
  const everOpened = signal(props.mobile || Boolean(untracked(() => props.board.open)));
  let search: InputRef | undefined;
  let pendingFocus = false;
  let previous = Boolean(untracked(() => props.board.open));
  effect(() => {
    const open = props.mobile || props.board.open === true;
    if (open) everOpened.set(true);
    if (open && !previous && !props.mobile) {
      pendingFocus = !search;
      search?.focus();
    }
    if (!open) pendingFocus = false;
    previous = open;
    untracked(() => props.board.onScreenChange?.(open));
  });
  cleanup(() => props.board.onScreenChange?.(false));
  const branch = computed(() => props.board.active ? ["active"] : ["discovery"]);
  const shown = () => props.mobile || props.board.open === true;
  return () => {
    if (!everOpened()) return null;
    const board = props.board;
    const scope = () => <Scope board={board} tracker={null} mobile={props.mobile} projectOnly />;
    return <View testID={board.testID} class={props.mobile ? "h-full min-h-0" : "absolute inset-0 z-10 bg-background"}
      accessibilityElementsHidden={!shown()} style={{ visibility: shown() ? "visible" : "hidden", direction: board.dir ?? direction() }}
    ><PageRoot surface="board">{() => <ErrorBoundary>
      <Each of={branch()} key={(entry) => entry}>{(entry) => entry() === "discovery" ? <>
        {props.mobile ? <MobileBoardHeader id={board.testID} onClose={board.onClose}>{scope()}</MobileBoardHeader>
          : <View class="h-12 shrink-0 flex-row items-center gap-1 border-b border-edge px-2"><View class="min-w-0 flex-row gap-1">{scope()}</View></View>}
        <Discovery board={board} />
      </> : <>
        {() => board.active?.tab === "repository" && board.repository?.discoveryFailed && board.repository.status === "ready" ? <Discovery board={board} banner /> : null}
        <Each of={board.active ? [board.active] : []} key={(entry) => entry.scopeKey}>{(entry) => (
          <BoardBody board={board} active={entry()} mobile={props.mobile} searchRef={(ref) => {
            search = ref;
            board.onSearchRef?.(ref);
            if (pendingFocus) {
              pendingFocus = false;
              ref.focus();
            }
          }} />
        )}</Each>
      </>}</Each>
    </ErrorBoundary>}</PageRoot></View>;
  };
}

export function SourceBoardView(props: SourceBoardProps & { mobile?: boolean }) {
  return <Board board={props} mobile={props.mobile === true} />;
}

export function MobileSourceBoard(props: SourceBoardProps & { onLeave: () => void; onClose: () => void }) {
  return <Board board={props} mobile />;
}
