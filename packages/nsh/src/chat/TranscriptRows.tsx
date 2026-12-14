import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { PartImage, PartText, ToolDiff, ToolOutput, Transcript as NativeTranscript } from "openchamber-native";

import { contextPartClipsWhenCollapsed, contextPartsPastCollapse } from "@/components/chat/message/partUtils";
import { INLINE_TEXT_LINK_STYLE, USER_BUBBLE_TEXT_LINK_CLASS } from "@/components/chat/message/body/userBubbleLinkStyle";
import { shownEffortLabel } from "@/components/chat/mobileControlsUtils";
import { fileWithDiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { formatFileSize } from "@/lib/fileSize";
import { directoryKeyOn, locationOf } from "@/lib/locations/location";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { readSourceControlProvider } from "@/lib/source-control/providers/registry";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import type { PartShell } from "openchamber-native";
import { phoneSurface } from "../host/phone-surface";
import { t } from "../lib/i18n";
import { formatTurnDuration } from "../lib/timeFormat";
import { turnFooterModel } from "../lib/turn-footer-model";
import { select } from "../state/bind";
import { codeBlockLineWrap, setCodeBlockLineWrap, setTableCellWrap, tableCellWrap } from "../stores/chat-wrap";
import type { PartSearchStore } from "../stores/transcript-search";
import { ErrorContent } from "../ui/assistant-message-body";
import { AssistantTurnFooterFacts } from "../ui/assistant-turn-footer";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { CopyToolOutputButton } from "../ui/copy-tool-output-button";
import { DiffViewToggle, type DiffViewMode } from "../ui/diff-view-toggle";
import { OpenSubtaskButton } from "../ui/open-subtask-button";
import { rowTooltip } from "../ui/row-tooltip";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { Icon, type IconName } from "../ui/icon";
import { Tooltip } from "../ui/tooltip";
import { ToolDuration } from "../ui/tool-duration";
import { renderPathLikeGitChanges } from "../ui/tool-path-rendering";
import { resolveToolIcon, TOOL_ICON_CLASS } from "../ui/tool-presentation";
import { FileTypeIcon } from "../ui/file-type-icon";
import { isFileChangeTool, isPatchTool, isShellTool, isSubagentTool, isTodoWriteTool, subagentAgent, toolDescription } from "@/lib/opencode/tools";
import { getToolMetadata } from "@/lib/toolHelpers";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import UserContextPart from "../ui/parts-user-context-part";
import { TextSelectionMenu, type TextSelectionRect } from "../ui/text-selection-menu";

import { createPartSelection, liveSelectionMenuProps, type GuestSelectionActions } from "./live-selection";
import { createPartFileLinks } from "./file-readers";
import { LiveUiBlock, type LiveUiBlocks } from "./live-ui-block";
import type { PromptContext } from "./message-contexts";
import { activityLabels, foldTitle, readToolState } from "./activity-summary";
import type { Row, Summary } from "./rows";
import { TranscriptToolDetails } from "./TranscriptToolDetails";
import { BlockBody } from "../ui/tool-block-line";

type Of<K extends Row["kind"]> = Extract<Row, { kind: K }>;

const NO_TERMS: string[] = [];

/** A row's selection state while the transcript selects messages; null outside that mode. */
export type RowSelection = { selected: boolean; toggle: () => void };

/**
 * React's MessageSelectionMark (`components/chat/messageSelection`): the checkbox stands in a
 * gutter at the start of the message column, offset from the column's content edge by the
 * gutter's width minus a quarter rem, so it never moves the message it belongs to.
 */
function SelectionMark(props: { kind: "prompt" | "answer"; selection?: () => RowSelection | null }) {
  return () => {
    const selection = props.selection?.() ?? null;
    if (!selection) return null;
    return (
      <View class={`absolute -start-9 z-10 size-5 items-center justify-center ${props.kind === "prompt" ? "top-[15px]" : "top-[3px]"}`}>
        <Checkbox
          checked={selection.selected}
          onChange={() => selection.toggle()}
          ariaLabel={t(props.kind === "prompt" ? "chat.messageSelection.selectPrompt" : "chat.messageSelection.selectAnswer")}
          class="size-4 min-h-4 min-w-4"
          iconClass="scale-[1.2]"
        />
      </View>
    );
  };
}

export type TranscriptTableExpansion = {
  width: () => number;
  keys: (partId: string) => string[];
  set: (partId: string, key: string, expanded: boolean) => void;
};

function ChatPartText(props: {
  partId: string;
  variant: "user" | "assistant" | "reasoning";
  /** Override the current surface for embedded transcripts. */
  phone?: boolean;
  tableExpansion?: TranscriptTableExpansion;
  search?: PartSearchStore;
  clip?: () => ViewRef | undefined;
  onSelect?: (text: string, rect: TextSelectionRect) => void;
  uiBlocks?: { blocks: LiveUiBlocks; settled: () => boolean };
}) {
  let view: ViewRef | undefined;
  const uiBlocks = props.uiBlocks;
  const fileLinks = uiBlocks
    ? createPartFileLinks({ partId: () => props.partId, directory: uiBlocks.blocks.directory, settled: uiBlocks.settled })
    : null;
  const search = computed(() => props.search?.partSearch(props.partId) ?? null);
  const reportLayout = (top: number, height: number) => {
    const order = search()?.current ?? null;
    if (order === null) return;
    props.search?.reportLayout({
      partId: () => props.partId,
      order,
      measure: async () => {
        const [part, clip] = await Promise.all([view?.measure() ?? null, props.clip?.()?.measure() ?? null]);
        if (!part) return null;
        const match = { top: part.pagePosition.y + top, height };
        if (!clip) return match;
        const box = { top: clip.pagePosition.y, height: clip.bounds.size.height };
        return match.top < box.top - 1 || match.top + height > box.top + box.height + 1 ? box : match;
      },
    });
  };
  return (
    <PartText
      ref={(node: ViewRef) => {
        view = node;
      }}
      partId={props.partId}
      variant={props.variant}
      phone={props.phone ?? phoneSurface()}
      searchTerms={search()?.terms ?? NO_TERMS}
      searchCurrent={search()?.current ?? undefined}
      onSearchMatchLayout={({ top, height }) => reportLayout(top, height)}
      codeWrap={codeBlockLineWrap()}
      codeCopyLabel={t("markdownRenderer.code.actions.copyTitle")}
      codeCopiedLabel={t("markdownRenderer.code.actions.copiedTitle")}
      tableCellWrap={tableCellWrap()}
      tableExpand={props.tableExpansion !== undefined}
      tableExpandWidth={props.tableExpansion?.width() ?? 0}
      expandedTableKeys={props.tableExpansion?.keys(props.partId) ?? NO_TERMS}
      tableExpandLabel={t("markdownRenderer.table.actions.expandTitle")}
      tableFitLabel={t("markdownRenderer.table.actions.fitMessageWidthTitle")}
      onTableExpansionChange={({ key, expanded }) => props.tableExpansion?.set(props.partId, key, expanded)}
      onCodeWrapChange={({ wrap }) => setCodeBlockLineWrap(wrap)}
      onTableCellWrapChange={({ wrap }) => setTableCellWrap(wrap)}
      onSelectionChange={({ text, left, top, width, height }) => props.onSelect?.(text, { left, top, width, height })}
      pressableCodes={fileLinks?.pressable() ?? NO_TERMS}
      onCodePress={(event) => fileLinks?.press(event)}
      renderUiBlock={uiBlocks
        ? (block: { code: string; complete: boolean }) => (
          <LiveUiBlock code={block.code} complete={block.complete} partId={props.partId} settled={uiBlocks.settled()} blocks={uiBlocks.blocks} />
        )
        : undefined}
    />
  );
}

const META = "text-[12.5px] leading-[18px]";
const ROW_TEXT = "text-[12.5px] leading-5 sm:leading-6 tracking-normal";
const FOLD_LINE = `group/fold w-full min-w-0 flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1 text-tools-description ${ROW_TEXT}`;

type ActivityKind = "edit" | "run" | "explore" | "other";
const GROUP_ICON: Record<ActivityKind, IconName> = { edit: "group-edit", run: "group-run", explore: "group-explore", other: "group-other" };
const activityKind = (summary: Summary): ActivityKind =>
  summary.files > 0 ? "edit" : summary.commands > 0 ? "run" : summary.explored || summary.searchedWeb ? "explore" : "other";

// React's FoldLineView icon box: the row's icon, its caret on hover, the open caret once expanded.
function FoldIcon(props: { icon: () => IconName; open: () => boolean }) {
  return (
    <View class="relative size-3.5 shrink-0 text-tools-icon">
      <If when={props.open()} else={
        <>
          <Icon name={props.icon()} class="absolute inset-0 size-3.5 group-hover/fold:opacity-0" />
          <Icon name="arrow-right-s" class="absolute inset-0 size-3.5 opacity-0 group-hover/fold:opacity-100" />
        </>
      }>
        <Icon name="arrow-down-s" class="absolute inset-0 size-3.5" />
      </If>
    </View>
  );
}

const indent = (depth: number) => ({ paddingLeft: depth * 20 });

function Guides(props: { depth: () => number }) {
  return (
    <If when={props.depth() > 0}>
      <View class="absolute top-0 bottom-0 left-0 flex-row" style={{ width: props.depth() * 20 }}>
        <View class="ml-2 w-px bg-tools-border" />
      </View>
    </If>
  );
}

function Counts(props: { additions: () => number; deletions: () => number }) {
  return (
    <If when={props.additions() + props.deletions() > 0}>
      <View class="shrink-0 flex-row items-baseline gap-1 whitespace-nowrap">
        <Text class={`${META} text-status-success`}>{`+${props.additions()}`}</Text>
        <Text class={`${META} text-status-error`}>{`−${props.deletions()}`}</Text>
      </View>
    </If>
  );
}

function UserFile(props: { file: () => PartShell }) {
  const name = () => props.file().target ?? "File";
  const image = () => (props.file().mime ?? "").startsWith("image/");
  const detail = () => {
    const extension = name().includes(".") ? name().split(".").pop()?.toUpperCase() ?? "" : "";
    return [extension, formatFileSize(props.file().size)].filter(Boolean).join(" · ");
  };
  return (
    <View testID={`message-file-${name()}`} class={image() ? "items-start gap-1" : "h-16 w-36 justify-between rounded-lg bg-muted px-2 py-1"}>
      <If when={image()} else={<View class="flex-1 justify-between"><Text class="text-[12.5px] leading-[17px] text-surface-foreground">{name()}</Text><Text class={`${META} text-muted-foreground`}>{detail()}</Text></View>}>
        <PartImage partId={props.file().id} />
        <Text class="max-w-[128px] text-[12.5px] leading-[17px] text-surface-foreground">{name()}</Text>
      </If>
    </View>
  );
}

const userLineHeight = () => phoneSurface() ? 26 : 24;
const MICRO = "text-[12px] leading-[17px]";
const KEPT_NATURAL_HEIGHTS = 4000;
// A prompt's text height from its last layout, by message. The list recycles a cell for another prompt and keeps
// the row's component (`If` renders once per change of truthiness), so the row reads the height of the prompt it
// shows now: its clip and toggle are right in its first layout, not one layout later, when the row would grow or
// shrink under the user's eyes.
const naturalHeights = new Map<string, number>();
const rememberNaturalHeight = (messageId: string, height: number) => {
  naturalHeights.delete(messageId);
  naturalHeights.set(messageId, height);
  const oldest = naturalHeights.size > KEPT_NATURAL_HEIGHTS ? naturalHeights.keys().next().value : undefined;
  if (oldest !== undefined) naturalHeights.delete(oldest);
};

export function UserRow(props: {
  row: () => Of<"user">;
  contexts: () => readonly PromptContext[];
  search?: PartSearchStore;
  actions?: JSX.Element;
  selected?: () => boolean;
  /** Whether the transcript is selecting messages: a press on the bubble toggles this prompt. */
  selecting?: () => boolean;
  onToggleSelection?: () => void;
  /** The gutter checkbox while the transcript selects messages. */
  selection?: () => RowSelection | null;
}) {
  const collapsible = select(useUIStore, (state) => state.collapsibleUserMessages);
  // The prompt expanded in this cell, so a recycled cell shows the next prompt collapsed.
  const expandedMessage = signal<string | null>(null);
  const expanded = () => expandedMessage() === props.row().messageId;
  const setExpanded = (open: boolean) => expandedMessage.set(open ? props.row().messageId : null);
  const measuredHeights = signal(0);
  const naturalHeight = () => {
    measuredHeights();
    return naturalHeights.get(props.row().messageId) ?? 0;
  };
  const showsText = () => !props.row().blank || props.contexts().length === 0;
  const truncated = () => showsText() && collapsible() && naturalHeight() > userLineHeight() * 2 + 0.5;
  const collapsed = () => collapsible() && !expanded();
  let textBox: ViewRef | undefined;
  const id = (suffix: string) => `user-message-${props.row().messageId}-${suffix}`;

  effect(() => {
    if (!collapsible()) expandedMessage.set(null);
  });
  // Another prompt in this cell: the one before starts collapsed when it comes back, as a row scrolled out does.
  effect(() => {
    const messageId = props.row().messageId;
    if (untracked(expandedMessage) !== messageId) expandedMessage.set(null);
  });
  const measure = (height: number) => {
    const messageId = props.row().messageId;
    if (naturalHeights.get(messageId) === height) return;
    rememberNaturalHeight(messageId, height);
    measuredHeights.set(untracked(measuredHeights) + 1);
  };
  const expandFromText = () => {
    if (props.selecting?.()) {
      props.onToggleSelection?.();
      return;
    }
    if (collapsed() && truncated()) setExpanded(true);
  };
  const textLines = () => (!showsText() ? 0 : naturalHeight() > userLineHeight() * 1.5 ? 2 : 1);
  const pastCollapse = computed(() => (collapsed() ? contextPartsPastCollapse(props.contexts().map(({ part }) => part), textLines()) : null));
  const hiddenContexts = () => pastCollapse()?.size ?? 0;
  const shownContexts = () => props.contexts().filter(({ part }) => !pastCollapse()?.has(part));
  const clipsContext = () => shownContexts().some(({ part }) => contextPartClipsWhenCollapsed(part));
  const showToggle = () => collapsible() && (expanded() || truncated() || hiddenContexts() > 0 || clipsContext());
  const filenames = () => props.row().files.flatMap((file) => (file.target ? [file.target] : []));
  const toggleLabel = () => hiddenContexts() > 0
    ? t("chat.message.userText.showMoreHidden", { count: hiddenContexts() })
    : t(expanded() ? "chat.message.userText.showLess" : "chat.message.userText.showMore");

  return (
    <View class={`items-end ${phoneSurface() ? "pt-2" : "pt-4"}`}>
      <View class="relative w-full items-end">
        <SelectionMark kind="prompt" selection={props.selection} />
      <If when={props.row().files.length > 0}>
        <View class="mb-2 flex-row flex-wrap justify-end gap-1.5">
          <Each of={props.row().files} key={(file) => file.id}>
            {(file) => <UserFile file={file} />}
          </Each>
        </View>
      </If>
      <View class={`max-w-[85%] rounded-xl rounded-br-sm border border-primary/5 bg-chat-user-message-bg px-5 py-3 ${props.selected?.() ? "bg-linear-to-b from-interactive-selection to-interactive-selection" : ""}`}>
        <Each of={shownContexts()} key={(context) => context.part.id}>
          {(context, index) => (
            <UserContextPart
              testID={id(`context-${index()}`)}
              payload={context().payload}
              collapsed={collapsed()}
              onExpand={() => setExpanded(true)}
              attachmentFilenames={filenames()}
              fileWithDiffCommentOrigin={fileWithDiffCommentOrigin}
              changeRequestTerm={(provider) => readSourceControlProvider(provider).terminology.changeRequest}
            />
          )}
        </Each>
        <If when={showsText()}>
          <View
            testID={id("text")}
            ref={(node: ViewRef) => {
              textBox = node;
            }}
            class={`overflow-hidden ${collapsed() && truncated() ? "cursor-pointer" : ""}`}
            style={collapsed() ? { maxHeight: userLineHeight() * 2 } : undefined}
            onPress={expandFromText}
          >
            <View class="shrink-0" onLayout={({ bounds }) => measure(bounds.size.height)}>
              <If when={props.row().partId}>{(partId) => <ChatPartText partId={partId()} variant="user" search={props.search} clip={() => (collapsed() ? textBox : undefined)} />}</If>
            </View>
          </View>
        </If>
        <If when={showToggle()}>
          <View class="mt-1 flex-row items-center justify-end">
            <Text
              testID={id("toggle")}
              role="button"
              accessibilityState={{ expanded: expanded() }}
              class={`shrink-0 text-muted-foreground ${phoneSurface() ? "text-[16px] leading-[23px]" : MICRO} ${USER_BUBBLE_TEXT_LINK_CLASS}`}
              style={INLINE_TEXT_LINK_STYLE}
              onPress={() => {
                if (props.selecting?.()) {
                  props.onToggleSelection?.();
                  return;
                }
                setExpanded(!expanded());
              }}
            >
              {toggleLabel()}
            </Text>
          </View>
        </If>
        <If when={props.selecting?.()}>
          <View
            class="absolute inset-0 z-10 rounded-xl rounded-br-sm"
            role="none"
            focusable={false}
            accessibilityElementsHidden
            onPress={() => props.onToggleSelection?.()}
          />
        </If>
      </View>
      </View>
      {props.actions ?? <View class="h-8 flex-row items-center justify-end pt-2 opacity-0 hover:opacity-100">
        <Text class={`${META} text-muted-foreground`}>{new Date(props.row().created).toLocaleTimeString()}</Text>
      </View>}
    </View>
  );
}

// React's activityDescriptionNodes: "Changed N files" with its counts once every diff is known, then the
// rest, truncated, with all the labels in its tooltip; with no file changed the first label leads in title color.
function ActivityDescription(props: { summary: () => Summary }) {
  const files = () => props.summary().files;
  const labels = computed(() => activityLabels(props.summary()));
  const others = () => (files() > 0 ? labels() : labels().slice(1));
  return (
    <>
      <If when={files() > 0}>
        <View class="shrink-0 flex-row items-center gap-1">
          <Text class={`${ROW_TEXT} text-tools-title`}>
            {files() === 1 ? t("chat.liveActivity.changedFile", { count: 1 }) : t("chat.liveActivity.changedFiles", { count: files() })}
          </Text>
          <If when={props.summary().countsComplete}>
            <Counts additions={() => props.summary().additions} deletions={() => props.summary().deletions} />
          </If>
        </View>
      </If>
      <View testID="activity-description-rest" tooltip={labels().length > 0 ? <Text>{labels().join(" · ")}</Text> : undefined} class="min-w-0 shrink flex-row items-center gap-1.5">
        <If when={files() === 0 && labels().length > 0}>
          <Text class={`${ROW_TEXT} shrink-0 text-tools-title`}>{labels()[0]}</Text>
        </If>
        <If when={others().length > 0}>
          <Text class={`${ROW_TEXT} min-w-0 shrink truncate text-tools-description`}>{others().map((label) => `· ${label}`).join(" ")}</Text>
        </If>
      </View>
    </>
  );
}

// React's TurnFoldView: "Working…" while live, "Worked ·" and the description once settled, "Thinking" when no tool ran.
export function FoldRow(props: { row: () => Of<"fold">; onToggle: () => void }) {
  return (
    <View role="button" accessibilityState={{ expanded: props.row().open }} onPress={props.onToggle} class={FOLD_LINE}>
      <FoldIcon icon={() => "stack"} open={() => props.row().open} />
      <If when={foldTitle(props.row().summary, props.row().live) === "worked"} else={
        <Text class={`${ROW_TEXT} text-tools-title`}>
          {foldTitle(props.row().summary, props.row().live) === "working" ? t("chat.liveActivity.working") : t("chat.reasoningTrace.thinking")}
        </Text>
      }>
        <Text class={`${ROW_TEXT} text-tools-title`}>{`${t("chat.exchange.worked")} ·`}</Text>
        <If when={!props.row().open}><ActivityDescription summary={() => props.row().summary} /></If>
      </If>
      <If when={props.row().hidden > 0}>
        <Text class={`${ROW_TEXT} text-tools-description opacity-70`}>{`· ${t("chat.exchange.hiddenSteps", { count: props.row().hidden })}`}</Text>
      </If>
    </View>
  );
}

// React's GroupLineView: the group's description alone, with the live preview control.
export function GroupRow(props: { row: () => Of<"group">; onToggle: () => void; onMore?: () => void; directory: () => string; filePanelDirectory?: () => string }) {
  return (
    <View style={indent(props.row().depth)}>
      <Guides depth={() => props.row().depth} />
      <View class="w-full min-w-0 flex-row items-center gap-1.5">
        <View role="button" accessibilityState={{ expanded: props.row().open }} onPress={props.onToggle} class={`${FOLD_LINE} flex-1`}>
          <FoldIcon icon={() => GROUP_ICON[activityKind(props.row().summary)]} open={() => props.row().open} />
          <ActivityDescription summary={() => props.row().summary} />
        </View>
        <If when={props.row().more}>{(more) => (
          <Text role="button" onPress={() => props.onMore?.()} class={`${ROW_TEXT} shrink-0 whitespace-nowrap rounded-md px-1 py-1.5 opacity-60 sm:py-1 text-tools-description`}>
            {more().open ? t("chat.activityGroup.showLess") : t("chat.activityGroup.showEarlier", { count: more().hidden })}
          </Text>
        )}</If>
      </View>
      <If when={props.row().reads?.length}>
        <View class="min-w-0 flex-row flex-wrap items-center gap-1.5 ps-5">
          <Each of={props.row().reads ?? []} key={(read) => read.key}>
            {(read) => <ToolRow row={read} directory={props.directory} filePanelDirectory={props.filePanelDirectory} onToggle={props.onToggle} compactRead />}
          </Each>
        </View>
      </If>
    </View>
  );
}


function ExpandedShell(props: { row: () => Of<"tool"> }) {
  const partId = () => props.row().partId;
  const command = () => NativeTranscript.shellCommand(partId())?.trim();
  const canCopy = () => props.row().status === "completed" && NativeTranscript.hasCopyableToolOutput(partId());
  const copyOutput = () => NativeTranscript.copyableToolOutput(partId());
  return (
    <View class="ms-5 min-w-0 gap-1 pb-1">
      <If when={command()}>
        {(value) => <Text class="py-1 select-text whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-muted-foreground">{value()}</Text>}
      </If>
      <View class="relative min-h-7 min-w-0 ps-1.5 pe-8">
        <ToolOutput partId={partId()} language="bash" plainSurface />
        <If when={canCopy()}>
          <View class="absolute inset-e-2 top-1 z-10">
            <CopyToolOutputButton output={copyOutput} />
          </View>
        </If>
      </View>
    </View>
  );
}

type ToolDiffFile = ReturnType<typeof NativeTranscript.diffFiles>[number];

function useToolDiffMode() {
  const preferredMode = computed<DiffViewMode>(() =>
    useUIStore((state) => state.diffLayoutPreference) === "side-by-side" ? "side-by-side" : "unified");
  const mode = signal(preferredMode());
  effect(() => { mode.set(preferredMode()); });
  return mode;
}

function ToolDiffActions(props: {
  partId: string;
  file?: ToolDiffFile;
  directory: string;
  filePanelDirectory?: string;
  mode: DiffViewMode;
  onModeChange: (mode: DiffViewMode) => void;
}) {
  const mobileActions = useMobileAppActions();
  const workspace = () => locationOf(props.directory);
  const absolute = () => toAbsoluteFilePath(workspace().path, props.file?.path ?? "");
  const panelDirectory = () => props.filePanelDirectory || props.directory;
  const openFile = () => {
    const ui = useUIStore.getState();
    const path = directoryKeyOn(workspace(), absolute());
    ui.openContextFileAtLine(panelDirectory(), path, props.file?.line || 1, 1);
    mobileActions()?.openFiles();
  };
  const openDiff = () => {
    const ui = useUIStore.getState();
    const relative = getRelativePath(absolute(), workspace().path);
    if (!ui.isMobile) ui.openContextDiff(panelDirectory(), relative);
    ui.navigateToDiff(relative, false, "working");
  };
  const action = (label: string, icon: IconName, onPress: () => void) => (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon" class="size-6 shrink-0 text-muted-foreground hover:text-foreground"
        accessibilityLabel={label} onPress={onPress}>
        <Icon name={icon} class="size-3.5" />
      </Button>
    </Tooltip>
  );
  return (
    <>
      <DiffViewToggle testID={`tool-diff-${props.partId}-${props.file?.index ?? 0}-mode`}
        mode={props.mode} onModeChange={props.onModeChange} iconClassName="size-3.5" />
      <If when={Boolean(props.directory && props.file?.path)}>
        <If when={!props.file?.deleted}>
          {action(t("chat.toolPart.openFileAtFirstChange"), "file-edit", openFile)}
        </If>
        {action(t("chat.toolPart.openFileDiff"), "git-pull-request", openDiff)}
      </If>
    </>
  );
}

function ApplyPatchBody(props: { partId: string; directory: string; filePanelDirectory?: string; files: ToolDiffFile[] }) {
  const mode = useToolDiffMode();
  return (
    <View class="min-w-0 gap-3">
      <Each of={props.files} key={(file) => file.index}>
        {(file) => {
          const workspace = () => locationOf(props.directory);
          const absolute = () => toAbsoluteFilePath(workspace().path, file().path);
          const relative = () => getRelativePath(absolute(), workspace().path);
          return (
            <View class="min-w-0">
              <View class="mb-1 min-w-0 flex-row items-center gap-1 py-1">
                {renderPathLikeGitChanges(relative())}
                <ToolDiffActions partId={props.partId} file={file()} directory={props.directory}
                  filePanelDirectory={props.filePanelDirectory} mode={mode()} onModeChange={mode.set} />
              </View>
              <ToolDiff partId={props.partId} fileIndex={file().index} split={mode() === "side-by-side"} />
            </View>
          );
        }}
      </Each>
    </View>
  );
}

/** React's diff entry header for a one-file change: path, layout toggle and open actions above the diff. */
function ToolDiffBody(props: { partId: string; directory: string; filePanelDirectory?: string; file?: ToolDiffFile; mode: DiffViewMode; onModeChange: (mode: DiffViewMode) => void }) {
  const workspace = () => locationOf(props.directory);
  const relative = () => props.file?.path ? getRelativePath(toAbsoluteFilePath(workspace().path, props.file.path), workspace().path) : "";
  return (
    <View class="min-w-0">
      {props.file?.path ? (
        <View class="mb-1 min-w-0 flex-row items-center gap-1 py-1">
          {renderPathLikeGitChanges(relative())}
          <ToolDiffActions partId={props.partId} file={props.file} directory={props.directory}
            filePanelDirectory={props.filePanelDirectory} mode={props.mode} onModeChange={props.onModeChange} />
        </View>
      ) : null}
      <ToolDiff partId={props.partId} split={props.mode === "side-by-side"} />
    </View>
  );
}

export function ToolRow(props: {
  row: () => Of<"tool">;
  directory: () => string;
  filePanelDirectory?: () => string;
  openSession?: (sessionId: string, directory: string | null) => void;
  onToggle: () => void;
  compactRead?: boolean;
}) {
  const row = props.row;
  let header: ViewRef | undefined;
  const mobileActions = useMobileAppActions();
  const state = computed(() => readToolState(NativeTranscript.toolState, row().partId));
  const taskAgent = () => subagentAgent(state().input) ?? "subagent";
  const taskSession = computed(() => {
    if (!isSubagentTool(row().tool)) return null;
    const metadata = state().metadata;
    const id = metadata?.sessionID ?? metadata?.sessionId;
    return typeof id === "string" && id.trim() ? id : null;
  });
  const openSubtask = (sessionId: string) => {
    const directory = props.directory() || null;
    if (props.openSession) props.openSession(sessionId, directory);
    else if (directory) useSessionUIStore.getState().setCurrentSession(sessionId, directory);
  };
  const fileTarget = computed(() => {
    if (!isFileChangeTool(row().tool)) return null;
    const { input, metadata } = state();
    const file = input?.filePath || input?.file_path || input?.path || metadata?.filePath || metadata?.file_path || metadata?.path;
    return typeof file === "string" && file.trim() ? file : null;
  });
  const openChangedFile = () => {
    const file = fileTarget();
    const directory = props.directory();
    if (!file || !directory) return;
    const workspace = locationOf(directory);
    const path = directoryKeyOn(workspace, toAbsoluteFilePath(workspace.path, file));
    const first = NativeTranscript.diffFiles(row().partId)[0];
    useUIStore.getState().openContextFileAtLine(props.filePanelDirectory?.() || directory, path, first?.line || 1, 1);
    mobileActions()?.openFiles();
  };
  const readFile = computed(() => {
    const current = row();
    if (current.tool !== "read" || current.status !== "completed") return null;
    const { input, metadata } = state();
    const path = input?.filePath || input?.file_path || input?.path || metadata?.filePath || metadata?.file_path || metadata?.path;
    if (typeof path !== "string" || !path.trim()) return null;
    const line = [input?.offset, input?.line, metadata?.offset, metadata?.line].find((value): value is number =>
      typeof value === "number" && Number.isFinite(value));
    return { path, line };
  });
  const openReadFile = () => {
    const file = readFile();
    const directory = props.directory();
    const panelDirectory = props.filePanelDirectory?.() || directory;
    if (!file || !directory) return;
    const workspace = locationOf(directory);
    const path = locationOf(file.path).kind === "local"
      ? directoryKeyOn(workspace, toAbsoluteFilePath(workspace.path, file.path))
      : file.path;
    const ui = useUIStore.getState();
    if (file.line !== undefined && file.line > 0) ui.openContextFileAtLine(panelDirectory, path, file.line, 1);
    else ui.openContextFile(panelDirectory, path);
    mobileActions()?.openFiles();
  };
  const diffFiles = computed(() => {
    const current = row();
    return current.open && current.hasDiff ? NativeTranscript.diffFiles(current.partId) : [];
  });
  // Reacts describeTool: the rows subtitle, shown beside the tool name when there is no path target.
  const description = computed(() => {
    const current = row();
    if (!current.expandable || current.target || current.script?.preview) return null;
    const { input, metadata } = readToolState(NativeTranscript.toolState, current.partId);
    const described = toolDescription(current.tool, input, metadata);
    if (!described) return null;
    if (described.kind === "questions") return current.questionCount !== undefined ? null : t("chat.toolPart.questionsAsked", { count: described.count });
    if (described.kind === "files") return t("chat.toolPart.filesCount", { count: described.count });
    return described.kind === "text" ? described.value : null;
  });
  const fileGroups = computed(() => isPatchTool(row().tool) && diffFiles().length > 1
    && diffFiles().every((file) => file.path) ? diffFiles() : null);
  const headerDiffActions = () => row().open && row().hasDiff && !fileGroups();
  const mode = useToolDiffMode();
  if (props.compactRead) return (
    <View role="button" onPress={openReadFile} class="min-w-0 max-w-44 shrink flex-row items-center gap-1 rounded-md px-2 py-1 hover:bg-interactive-hover">
      <FileTypeIcon filePath={row().target ?? ""} class="size-3.5" />
      <Text class={`${ROW_TEXT} min-w-0 shrink truncate text-tools-title`}>{row().target?.split("/").at(-1)}</Text>
    </View>
  );
  return (
    <View style={indent(row().depth)}>
      <Guides depth={() => row().depth} />
      <View class={`group/tool w-full min-w-0 flex-row items-center gap-1 rounded-xl ${headerDiffActions() ? "pe-2" : ""}`}>
      <View
        ref={(view) => { header = view; }}
        role={row().expandable || readFile() ? "button" : undefined}
        onPress={readFile() ? openReadFile : row().expandable ? () => {
          if (!row().open && row().hasDiff) header?.focus();
          props.onToggle();
        } : undefined}
        accessibilityState={row().expandable ? { expanded: row().open } : undefined}
        class={`min-w-0 flex-1 flex-row items-center gap-1.5 rounded-xl py-1.5 ps-px sm:py-1 ${headerDiffActions() ? "" : "pe-2"} ${ROW_TEXT}`}
      >
        <View class="relative h-5 w-3.5 shrink-0">
          <View class={`absolute inset-0 items-center justify-center ${row().status === "error" ? "text-status-error" : "text-tools-icon"} ${row().open ? "opacity-0" : row().expandable ? "group-hover/tool:opacity-0" : ""}`}>
            <Icon name={resolveToolIcon(row().tool).icon as IconName} class={TOOL_ICON_CLASS} />
          </View>
          <If when={row().expandable}>
            <View class={`absolute inset-0 items-center justify-center text-tools-description ${row().open ? "" : "opacity-0 group-hover/tool:opacity-100"}`}>
              <Icon name={row().open ? "arrow-down-s" : "arrow-right-s"} class="size-3.5" />
            </View>
          </If>
        </View>
        <Text class={`${ROW_TEXT} shrink-0 font-normal transition-opacity duration-200 ${row().status === "error" ? "text-status-error" : "text-tools-description"} ${row().status === "running" ? "opacity-70" : ""}`}>
          {isTodoWriteTool(row().tool) ? t("chat.workStatus.section.tasks") : getToolMetadata(row().tool).displayName}
        </Text>
        <If when={fileTarget() && props.directory()}>
          <View role="button" accessibilityLabel={t("chat.toolPart.openFile")}
            onPress={openChangedFile} tooltip={rowTooltip(t("chat.toolPart.openFile"))}
            class="size-4 shrink-0 items-center justify-center text-tools-icon opacity-60 transition-opacity hover:opacity-100 focus-visible:opacity-100">
            <Icon name="external-link" class="size-3" />
          </View>
        </If>
        <If when={taskSession()}>
          {(id) => <OpenSubtaskButton sessionId={id()} agent={taskAgent()} agentLabel={taskAgent().charAt(0).toUpperCase() + taskAgent().slice(1)}
            isMobile={useUIStore((ui) => ui.isMobile)} openSubtask={openSubtask} />}
        </If>
        <If when={row().questionCount !== undefined}>
          <Text class={`${ROW_TEXT} min-w-0 shrink truncate text-tools-title`}>{t("chat.toolPart.questionsAsked", { count: row().questionCount ?? 0 })}</Text>
        </If>
        <If when={description()}>
          {(text) => (
            <Text class={`${ROW_TEXT} min-w-0 flex-1 truncate whitespace-nowrap text-tools-description`}>{text()}</Text>
          )}
        </If>
        <If when={row().script?.preview ?? row().target}>
          {(target) => (
            <View class={`min-w-0 flex-1 flex-row items-center gap-1 ${row().tool === "read" ? "hover:opacity-90" : ""}`}>
              <If when={(row().tool === "read" || Boolean(fileTarget())) && useUIStore((ui) => ui.showToolFileIcons)}>
                <FileTypeIcon filePath={target()} class="size-3.5" />
              </If>
              <Text
                class={`${ROW_TEXT} min-w-0 flex-1 truncate whitespace-nowrap text-tools-title`}
                style={row().script ? { writingDirection: "ltr" } : undefined}
              >{target()}</Text>
            </View>
          )}
        </If>
        <Counts additions={() => row().additions} deletions={() => row().deletions} />
        <If when={row().duration}>
          {(duration) => <Text class={`${ROW_TEXT} shrink-0 tabular-nums text-muted-foreground`}>{duration()}</Text>}
        </If>
        <If when={row().runningSince}>
          {(start) => <ToolDuration start={start()} />}
        </If>
      </View>
      <If when={headerDiffActions()}>
        <View class="shrink-0 flex-row items-center gap-1 opacity-0 transition-opacity group-hover/tool:opacity-100 group-focus-within/tool:opacity-100 pointer-coarse:opacity-100">
          <ToolDiffActions partId={row().partId} file={diffFiles()[0]} directory={props.directory()}
            filePanelDirectory={props.filePanelDirectory?.()} mode={mode()} onModeChange={mode.set} />
        </View>
      </If>
      </View>
      <If when={row().open}>
        <If when={isShellTool(row().tool) && !row().hasDiff && row().status !== "error"} else={
          <BlockBody onToggle={props.onToggle}>
            <If when={fileGroups()} else={
              <If when={row().hasDiff} else={<TranscriptToolDetails row={row()} />}>
                <ToolDiffBody partId={row().partId} directory={props.directory()} filePanelDirectory={props.filePanelDirectory?.()}
                  file={diffFiles()[0]} mode={mode()} onModeChange={mode.set} />
              </If>
            }>
              {(files) => <ApplyPatchBody partId={row().partId} directory={props.directory()}
                filePanelDirectory={props.filePanelDirectory?.()} files={files()} />}
            </If>
          </BlockBody>
        }>
          {() => <ExpandedShell row={row} />}
        </If>
      </If>
    </View>
  );
}

export function ReasoningRow(props: { row: () => Of<"reasoning">; onToggle: () => void }) {
  const row = props.row;
  return (
    <View style={indent(row().depth)}>
      <Guides depth={() => row().depth} />
      <View
        role="button"
        accessibilityLabel={t(row().open ? "chat.reasoningTrace.collapseAria" : "chat.reasoningTrace.expandAria")}
        accessibilityState={{ expanded: row().open }}
        onPress={props.onToggle}
        class={FOLD_LINE}
      >
        <FoldIcon icon={() => "brain-ai-3"} open={() => row().open} />
        <Text class={`${ROW_TEXT} text-tools-description`}>{row().live ? "Thinking…" : "Thinking"}</Text>
        <If when={!row().open && !row().live}>
          <Text class={`${ROW_TEXT} min-w-0 flex-1 truncate whitespace-nowrap text-tools-description`}>{row().preview}</Text>
        </If>
      </View>
      <If when={row().open}>
        <View class="relative ms-2 max-h-80 ps-3 pt-1 pb-2">
          <View class="absolute inset-s-0 top-0 bottom-0 w-px bg-tools-border" />
          <ChatPartText partId={row().partId} variant="reasoning" />
        </View>
      </If>
    </View>
  );
}

export type TextRowSelectionMenu = {
  sessionId: () => string | null;
  directory: () => string | null;
  messageOf: (partId: string) => string | undefined;
  guests: GuestSelectionActions;
};

export function TextRow(props: {
  row: () => Of<"text">;
  /** The phone transcript: the answer takes the mobile web's 16/26 prose. */
  phone?: boolean;
  tableExpansion?: TranscriptTableExpansion;
  search?: PartSearchStore;
  onSelect: (text: string) => void;
  /** Mounts React's TextSelectionMenu over the answer's text: Comment, Ask, Add to chat. */
  selectionMenu?: TextRowSelectionMenu;
  /** Draws the answer's UI blocks (openui-lang fences) and delivers their answers. */
  uiBlocks?: LiveUiBlocks;
  /** The gutter checkbox on the answer's opening text while the transcript selects messages. */
  selection?: () => RowSelection | null;
}) {
  const box = signal<ViewRef | null>(null);
  const menu = props.selectionMenu;
  const messageId = () => menu?.messageOf(props.row().partId) ?? null;
  const selection = menu ? createPartSelection(messageId) : null;
  return (
    <View ref={box.set} class="relative my-1" style={indent(props.row().depth)}>
      <SelectionMark kind="answer" selection={props.selection} />
      {menu && selection ? (
        <TextSelectionMenu
          {...liveSelectionMenuProps(menu.sessionId, menu.directory)}
          selectionActions={menu.guests.actions()}
          runSelectionAction={menu.guests.run}
          testID={`selection-menu-${props.row().partId}`}
          containerRef={box}
          readingKey={messageId() ?? props.row().partId}
          textSelection={selection.driver}
        />
      ) : null}
      <ChatPartText
        partId={props.row().partId}
        variant="assistant"
        phone={props.phone === true}
        tableExpansion={props.row().depth === 0 ? props.tableExpansion : undefined}
        search={props.search}
        uiBlocks={props.uiBlocks ? { blocks: props.uiBlocks, settled: () => !props.row().live } : undefined}
        onSelect={(text, rect) => {
          props.onSelect(text);
          selection?.report(text, rect);
        }}
      />
    </View>
  );
}

export function FooterRow(props: { row: () => Of<"footer">; directory?: () => string; actions?: JSX.Element }) {
  const providers = select(useConfigStore, (state) => state.providers);
  const model = () => {
    const row = props.row();
    return turnFooterModel(providers(), row.providerId, row.modelId, row.variant);
  };
  const duration = () => {
    const ms = props.row().durationMs;
    return ms == null ? undefined : formatTurnDuration(ms);
  };
  return (
    <>
      <If when={props.row().error}>{(error) => (
        <ErrorContent
          errorMessage={error().text}
          errorResponseBody={error().responseBody}
          testID={`transcript-turn-${props.row().messageId}`}
        />
      )}</If>
      <View class="mt-2 mb-1 pb-2">
        {/* React's footer keeps its changed-files row mounted under the facts row, so its column
            always spends the 1.5 gap on it; with no row here the footer would stand 6px shorter. */}
        <View class="mb-1.5 min-w-0 flex-row items-center gap-3">
          <View class={`min-w-0 shrink flex-row items-center whitespace-nowrap text-muted-foreground ${phoneSurface() ? "text-[16px] leading-[23px]" : META}`}>
            <AssistantTurnFooterFacts
              modelName={model().name}
              providerID={props.row().providerId}
              agentName={props.row().agent || undefined}
              effortLabel={model().variant ? shownEffortLabel(model().variant) : null}
              durationText={duration()}
              timestamp={null}
            />
          </View>
          {props.actions}
        </View>
        <If when={props.row().changedPaths?.length}>
          <View class="min-w-0 flex-row flex-wrap items-center gap-1.5">
            <Each of={props.row().changedPaths} key={(path) => path}>
              {(path) => (
                <View role="button" accessibilityLabel={path()} class="h-8 min-w-0 max-w-full flex-row items-center gap-1.5 rounded-md px-2 hover:bg-interactive-hover"
                  onPress={() => {
                    const directory = props.directory?.();
                    if (directory) useUIStore.getState().openContextDiff(directory, path());
                  }}>
                  <FileTypeIcon filePath={path()} class="size-3.5" />
                  <Text class="min-w-0 shrink truncate text-[12.5px] text-muted-foreground">{path().split("/").at(-1) || path()}</Text>
                </View>
              )}
            </Each>
          </View>
        </If>
      </View>
    </>
  );
}
