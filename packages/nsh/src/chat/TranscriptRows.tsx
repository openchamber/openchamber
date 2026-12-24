import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, PressEvent, ViewRef } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { formatShellCommandPreview } from "@/components/chat/message/parts/toolRow/shellCommandPreview";
import { getLastOutputLine } from "@/components/chat/message/parts/toolOutput";
import { getPrimaryToolPath } from "@/components/chat/message/parts/toolDiffUtils";
import { scriptPresentation } from "@/components/chat/message/parts/toolRow/scriptPresentation";
import { openSkillSettings } from "@/components/sections/skills/openSkillSettings";
import { contextPartClipsWhenCollapsed, contextPartsPastCollapse } from "@/components/chat/message/partUtils";
import { INLINE_TEXT_LINK_STYLE, USER_BUBBLE_TEXT_LINK_CLASS } from "@/components/chat/message/body/userBubbleLinkStyle";
import { parseGeneratedJsonResult } from "@/components/chat/message/parts/generatedJsonResult";
import { shownEffortLabel } from "@/components/chat/mobileControlsUtils";
import { fileWithDiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { directoryKeyOn, locationOf } from "@/lib/locations/location";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { readSourceControlProvider } from "@/lib/source-control/providers/registry";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildOpensHere, openChildSession } from "../app/surfaces/open-child";
import { phoneSurface } from "../host/phone-surface";
import { t, translate } from "../lib/i18n";
import { formatTurnDuration } from "../lib/timeFormat";
import { turnFooterModel } from "../lib/turn-footer-model";
import { select } from "../state/bind";
import type { PartSearchStore } from "../stores/transcript-search";
import { GeneratedJsonResultCard } from "../ui/generated-json-result-card";
import { ErrorContent } from "../ui/assistant-message-body";
import { AssistantTurnFooterFacts } from "../ui/assistant-turn-footer";
import { Checkbox } from "../ui/checkbox";
import { DiffCount } from "../ui/diff-count/diff-count";
import { OpenSubtaskButton } from "../ui/open-subtask-button";
import { rowTooltip } from "../ui/row-tooltip";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { Icon, type IconName } from "../ui/icon";
import { PromptOriginLink } from "../ui/prompt-origin-link";
import { ToolDuration } from "../ui/tool-duration";
import { toolRowText } from "../ui/tool-row-text";
import { resolveToolIcon, TOOL_ICON_CLASS } from "../ui/tool-presentation";
import type { ToolPart } from "@/lib/opencode/model";
import { isExecuteTool, isFileChangeTool, isPatchTool, isShellTool, isSkillTool, isSubagentTool, isTodoWriteTool, subagentAgent, toolDescription } from "@/lib/opencode/tools";
import { getToolMetadata } from "@/lib/toolHelpers";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import UserContextPart from "../ui/parts-user-context-part";

import type { TranscriptSelection } from "./live-selection";
import { UserFile } from "./UserFile";
import { SteerWaitOutline } from "../ui/steer-wait-outline";
import type { RoundedBox } from "@/hooks/useRoundedBox";
import type { LiveUiBlocks } from "./live-ui-block";
import { BUBBLE_CORNERS, useShownSteerWait } from "./steer-wait";
import { ChatPartText, type TranscriptTableExpansion } from "./part-text";
import { withCards, type PromptContext } from "./message-contexts";
import type { PromptLinkChips } from "./prompt-link-chips";
import { pendingPromptText } from "./pending-prompts";
import { activityLabels, foldTitle, readToolState } from "./activity-summary";
import { SEARCH_TOOLS, FETCH_TOOLS, shortDescription, ToolDetail, inputText, useBusyTitle, type ToolRowDetail } from "./tool-row-detail";
import { toolPart } from "./rows";
import { createSubagentCall } from "./subagent-call";
import { SubagentStop } from "./subagent-stop";
import type { Row, Summary } from "./rows";
import { ExpandedShell } from "./ExpandedShell";
import { FooterChangedFiles } from "./FooterChangedFiles";
import { McpAppRow } from "./McpAppRows";
import { TranscriptToolDetails } from "./TranscriptToolDetails";
import { patchedFiles, PatchedFilesLine, patchedPath } from "./patched-files";
import { useToolDiffMode, ToolDiffActions, ApplyPatchBody, ToolDiffBody, toolDiffEntries } from "./tool-diff-rows";
import { Disclosure } from "../ui/motion/disclosure";
import { prefersReducedMotion } from "../ui/motion/height-motion";
import { BlockBody } from "../ui/tool-block-line";
import { REASONING_BODY_MS } from "../ui/reasoning-body";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";

type Of<K extends Row["kind"]> = Extract<Row, { kind: K }>;

/** A row's selection state while the transcript selects messages; null outside that mode. */
export type RowSelection = { selected: boolean; toggle: (event?: PressEvent) => void };

/**
 * React's MessageSelectionMark (`components/chat/messageSelection`): the checkbox stands in a
 * gutter at the start of the message column, offset from the column's content edge by the
 * gutter's width minus a quarter rem, so it never moves the message it belongs to.
 */
function SelectionMark(props: { kind: "prompt" | "answer"; selection?: () => RowSelection | null; showCheckbox?: () => boolean }) {
  return () => {
    const selection = props.selection?.() ?? null;
    if (!selection) return null;
    const cover = <View class="absolute inset-0 z-10 cursor-pointer" role="none" focusable={false} accessibilityElementsHidden onPress={selection.toggle} />;
    if (props.showCheckbox?.() === false) return cover;
    return (
      <>
      {cover}
      <View class={`absolute -start-9 z-10 size-5 items-center justify-center ${props.kind === "prompt" ? "top-[15px]" : "top-[3px]"}`}>
        <Checkbox
          checked={selection.selected}
          onChange={() => selection.toggle()}
          ariaLabel={t(props.kind === "prompt" ? "chat.messageSelection.selectPrompt" : "chat.messageSelection.selectAnswer")}
          class="size-4 min-h-4 min-w-4"
          iconClass="scale-[1.2]"
        />
        <View class="absolute inset-0 cursor-pointer" role="none" focusable={false} accessibilityElementsHidden onPress={selection.toggle} />
      </View>
      </>
    );
  };
}

function SelectionTint(props: { class: string; group: "prompt" | "answer"; selection?: () => RowSelection | null }) {
  return () => {
    const selection = props.selection?.() ?? null;
    if (!selection) return null;
    const hover = props.group === "prompt" ? "group-hover/prompt-unit:bg-interactive-hover" : "group-hover/answer-unit:bg-interactive-hover";
    return <View accessibilityElementsHidden style={{ pointerEvents: "none" }}
      class={`absolute transition-colors duration-[120ms] ease-out ${props.class} ${selection.selected ? "bg-interactive-selection" : hover}`} />;
  };
}

const META = "text-[12.5px] leading-[18px]";
const countText = () => phoneSurface() ? toolRowText() : META;
const foldLine = () => `group/fold w-full min-w-0 flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1 text-tools-description ${toolRowText()}`;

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
          <Icon name={props.icon()} class="absolute inset-0 size-3.5 group-hover/fold:opacity-0 group-focus-visible/fold:opacity-0" />
          <Icon name="arrow-right-s" class="absolute inset-0 size-3.5 opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100" />
        </>
      }>
        <Icon name="arrow-down-s" class="absolute inset-0 size-3.5" />
      </If>
    </View>
  );
}

function RowGlyph(props: { icon: IconName; iconClass?: string; open: boolean; expandable: boolean; error?: boolean; class: string }) {
  return (
    <View class={`relative w-3.5 shrink-0 ${props.class}`}>
      <View class={`absolute inset-0 items-center justify-center transition-opacity ${props.error ? "text-status-error" : "text-tools-icon"} ${props.open ? "opacity-0" : props.expandable ? "group-hover/tool:opacity-0" : ""}`}>
        <Icon name={props.icon} class={props.iconClass ?? "size-3.5"} />
      </View>
      <If when={props.expandable}>
        <View class={`absolute inset-0 items-center justify-center transition-opacity ${props.open ? "opacity-100" : "opacity-0 group-hover/tool:opacity-100"}`}>
          <Icon name={props.open ? "arrow-down-s" : "arrow-right-s"} class="size-3.5" />
        </View>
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
        <Text class={`${countText()} text-status-success`}>{`+${props.additions()}`}</Text>
        <Text class={`${countText()} text-status-error`}>{`−${props.deletions()}`}</Text>
      </View>
    </If>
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

const enteredPrompts = new Set<string>();

export function UserRow(props: {
  row: () => Of<"user">;
  directory?: () => string;
  contexts: () => readonly PromptContext[];
  linkChips?: () => PromptLinkChips | null;
  search?: PartSearchStore;
  actions?: JSX.Element;
  /** The gutter checkbox while the transcript selects messages. */
  selection?: () => RowSelection | null;
  /** The collapsed prompt is about to open. */
  onExpand?: () => void;
}) {
  const collapsible = select(useUIStore, (state) => state.collapsibleUserMessages);
  // The prompt expanded in this cell, so a recycled cell shows the next prompt collapsed.
  const expandedMessage = signal<string | null>(null);
  const expanded = () => expandedMessage() === props.row().messageId;
  const setExpanded = (open: boolean) => {
    if (open) props.onExpand?.();
    expandedMessage.set(open ? props.row().messageId : null);
  };
  const measuredHeights = signal(0);
  const naturalHeight = () => {
    measuredHeights();
    return naturalHeights.get(props.row().messageId) ?? 0;
  };
  const cards = computed(() => withCards(props.contexts()));
  const linkChips = computed(() => props.linkChips?.() ?? null);
  const showsText = () => !props.row().blank || (cards().length === 0 && !props.row().origin);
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
  const entering = signal(false);
  effect(() => {
    const { messageId, partIds } = props.row();
    if (enteredPrompts.has(messageId) || !untracked(() => partIds.some((partId) => pendingPromptText(partId) !== null))) {
      entering.set(false);
      return;
    }
    enteredPrompts.add(messageId);
    if (prefersReducedMotion()) return;
    entering.set(true);
    const frame = requestAnimationFrame(() => entering.set(false));
    return () => cancelAnimationFrame(frame);
  });
  const bubble = signal<RoundedBox | null>(null);
  const waits = useShownSteerWait(() => props.row().messageId, () => props.row().steering, () => props.row().created);
  const measure = (height: number) => {
    const messageId = props.row().messageId;
    if (naturalHeights.get(messageId) === height) return;
    rememberNaturalHeight(messageId, height);
    measuredHeights.set(untracked(measuredHeights) + 1);
  };
  const expandFromText = () => {
    if (collapsed() && truncated()) setExpanded(true);
  };
  const textLines = () => (!showsText() ? 0 : naturalHeight() > userLineHeight() * 1.5 ? 2 : 1);
  const pastCollapse = computed(() => (collapsed() ? contextPartsPastCollapse(cards().map(({ part }) => part), textLines()) : null));
  const hiddenContexts = () => pastCollapse()?.size ?? 0;
  const shownContexts = () => cards().filter(({ part }) => !pastCollapse()?.has(part));
  const clipsContext = () => shownContexts().some(({ part }) => contextPartClipsWhenCollapsed(part));
  const showToggle = () => collapsible() && (expanded() || truncated() || hiddenContexts() > 0 || clipsContext());
  const filenames = () => props.row().files.flatMap((file) => (file.target ? [file.target] : []));
  const toggleLabel = () => hiddenContexts() > 0
    ? t("chat.message.userText.showMoreHidden", { count: hiddenContexts() })
    : t(expanded() ? "chat.message.userText.showLess" : "chat.message.userText.showMore");

  return (
    <View class={`items-end ${phoneSurface() ? "pt-2" : "pt-4"}`}>
      <View class={`group/prompt-unit relative w-full items-end transition-[opacity,transform] duration-300 ease-out ${entering() ? "opacity-0 translate-y-2" : "opacity-100 translate-y-0"}`}>
        <SelectionMark kind="prompt" selection={props.selection} />
      <If when={props.row().files.length > 0}>
        <View class="mb-2 flex-row flex-wrap justify-end gap-1.5">
          <Each of={props.row().files} key={(file) => file.id}>
            {(file) => <UserFile file={file} directory={props.directory} />}
          </Each>
        </View>
      </If>
      <View onLayout={({ bounds }) => bubble.set({ ...BUBBLE_CORNERS, width: bounds.size.width, height: bounds.size.height })} class={`max-w-[85%] rounded-xl rounded-br-sm border ${waits() ? "border-transparent" : "border-primary/5"} bg-chat-user-message-bg px-5 py-3`}>
        <SelectionTint group="prompt" class="inset-0 rounded-xl rounded-br-sm" selection={props.selection} />
        <If when={waits()}>
          <View class="absolute size-px select-none overflow-hidden opacity-0" accessibilityLiveRegion="polite"><Text>{t("chat.messageBody.status.waitingForAgent")}</Text></View>
          <SteerWaitOutline testID={id("waiting")} roundedBox={bubble()} />
        </If>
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
              <Each of={props.row().partIds} key={(partId) => partId}>
                {(partId) => (
                  <If when={pendingPromptText(partId())} else={<ChatPartText partId={partId()} variant="user" linkChips={linkChips()} search={props.search} clip={() => (collapsed() ? textBox : undefined)} />}>
                    {(text) => <Text testID={id("pending")} class={`text-foreground ${phoneSurface() ? "text-[16px] leading-[26px]" : "text-[14px] leading-[24px]"}`}>{linkChips()?.nodes(text()) ?? text()}</Text>}
                  </If>
                )}
              </Each>
            </View>
          </View>
        </If>
        <If when={props.row().origin}>
          {(origin) => <PromptOriginLink origin={origin()} openSessionLink={openSessionLink} testID={id("origin")} />}
        </If>
        <If when={showToggle()}>
          <View class="mt-1 flex-row items-center justify-end">
            <Text
              testID={id("toggle")}
              role="button"
              accessibilityState={{ expanded: expanded() }}
              class={`shrink-0 text-muted-foreground ${phoneSurface() ? "text-[16px] leading-[23px]" : MICRO} ${USER_BUBBLE_TEXT_LINK_CLASS}`}
              style={INLINE_TEXT_LINK_STYLE}
              onPress={() => setExpanded(!expanded())}
            >
              {toggleLabel()}
            </Text>
          </View>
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
          <Text class={`${toolRowText()} text-tools-title`}>
            {files() === 1 ? t("chat.liveActivity.changedFile", { count: 1 }) : t("chat.liveActivity.changedFiles", { count: files() })}
          </Text>
          <If when={props.summary().countsComplete}>
            <Counts additions={() => props.summary().additions} deletions={() => props.summary().deletions} />
          </If>
        </View>
      </If>
      <View testID="activity-description-rest" tooltip={labels().length > 0 ? <Text>{labels().join(" · ")}</Text> : undefined} class="min-w-0 shrink flex-row items-center gap-1.5">
        <If when={files() === 0 && labels().length > 0}>
          <Text class={`${toolRowText()} shrink-0 text-tools-title`}>{labels()[0]}</Text>
        </If>
        <If when={others().length > 0}>
          <Text class={`${toolRowText()} min-w-0 shrink truncate text-tools-description`}>{others().map((label) => `· ${label}`).join(" ")}</Text>
        </If>
      </View>
    </>
  );
}

// React's TurnFoldView: "Working…" while live, "Worked ·" and the description once settled, "Thinking" when no tool ran.
export function FoldRow(props: { row: () => Of<"fold">; onToggle: () => void }) {
  return (
    <View role="button" accessibilityState={{ expanded: props.row().open }} onPress={props.onToggle} class={foldLine()}>
      <FoldIcon icon={() => "stack"} open={() => props.row().open} />
      <If when={foldTitle(props.row().summary, props.row().live) === "worked"} else={
        <Text class={`${toolRowText()} text-tools-title`}>
          {foldTitle(props.row().summary, props.row().live) === "working" ? t("chat.liveActivity.working") : t("chat.reasoningTrace.thinking")}
        </Text>
      }>
        <Text class={`${toolRowText()} text-tools-title`}>{`${t("chat.exchange.worked")} ·`}</Text>
        <ActivityDescription summary={() => props.row().summary} />
      </If>
      <If when={props.row().hidden > 0}>
        <Text class={`${toolRowText()} text-tools-description opacity-70`}>{`· ${t("chat.exchange.hiddenSteps", { count: props.row().hidden })}`}</Text>
      </If>
    </View>
  );
}

// React's GroupLineView: the group's description alone, with the live preview control.
export function GroupRow(props: { row: () => Of<"group">; onToggle: () => void; onMore?: () => void }) {
  return (
    <View style={indent(props.row().depth)}>
      <Guides depth={() => props.row().depth} />
      <View class="w-full min-w-0 flex-row items-center gap-1.5">
        <View role="button" accessibilityState={{ expanded: props.row().open }} onPress={props.onToggle} class={`${foldLine()} ${props.row().more ? "shrink" : "flex-1"}`}>
          <FoldIcon icon={() => GROUP_ICON[activityKind(props.row().summary)]} open={() => props.row().open} />
          <ActivityDescription summary={() => props.row().summary} />
        </View>
        <If when={props.row().more}>{(more) => (
          <Text role="button" onPress={() => props.onMore?.()} class={`${toolRowText()} shrink-0 whitespace-nowrap rounded-md px-1 py-1.5 opacity-60 hover:opacity-100 focus-visible:opacity-100 sm:py-1 text-tools-description`}>
            {more().open ? t("chat.activityGroup.showLess") : t("chat.activityGroup.showEarlier", { count: more().hidden })}
          </Text>
        )}</If>
      </View>
    </View>
  );
}

export function ToolRow(props: {
  row: () => Of<"tool">;
  sessionID?: () => string;
  siblingCalls?: () => readonly ToolPart[];
  working?: () => boolean;
  directory: () => string;
  filePanelDirectory?: () => string;
  onToggle: () => void;
}) {
  const row = props.row;
  let header: ViewRef | undefined;
  const mobileActions = useMobileAppActions();
  const state = computed(() => readToolState(NativeTranscript.toolState, row().partId));
  const taskAgent = () => subagentAgent(state().input) ?? "subagent";
  const subagent = createSubagentCall({ row, sessionID: props.sessionID, directory: props.directory, siblingCalls: props.siblingCalls, working: props.working });
  const taskSession = subagent.session;
  const opensHere = ChildOpensHere();
  const openSubtask = (sessionId: string, label: string) => {
    const directory = props.directory();
    if (opensHere) opensHere(sessionId);
    else openChildSession(props.filePanelDirectory?.() || directory, sessionId, label, directory);
  };
  const fileTarget = computed(() => {
    if (!isFileChangeTool(row().tool)) return null;
    const { input, metadata } = state();
    if (isPatchTool(row().tool)) return getPrimaryToolPath(row().tool, input, metadata);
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
  const shownTarget = () => {
    const { target, tool } = row();
    if (!target || !(tool === "read" || isFileChangeTool(tool))) return target;
    const root = locationOf(props.directory()).path;
    return getRelativePath(toAbsoluteFilePath(root, target), root);
  };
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
  let shownDiffs: { partId: string; entries: ReturnType<typeof toolDiffEntries> } | undefined;
  const diffFiles = computed(() => {
    const current = row();
    if (!current.hasDiff) return [];
    if (current.open) shownDiffs = { partId: current.partId, entries: toolDiffEntries(NativeTranscript.diffFiles(current.partId)) };
    return shownDiffs?.partId === current.partId ? shownDiffs.entries : [];
  });
  const description = computed(() => {
    const current = row();
    if (!current.expandable || current.target) return null;
    const { input, metadata } = readToolState(NativeTranscript.toolState, current.partId);
    const described = toolDescription(current.tool, input, metadata);
    if (!described) return null;
    if (described.kind === "questions") return current.questionCount !== undefined ? null : t("chat.toolPart.questionsAsked", { count: described.count });
    if (described.kind === "files") return t("chat.toolPart.filesCount", { count: described.count });
    return described.kind === "text" ? described.value : null;
  });
  const script = computed(() => {
    const { tool, partId, status } = row();
    if (!isExecuteTool(tool)) return undefined;
    const part = toolPart({ id: partId, messageId: "", tool, status, started: null, ended: null }, NativeTranscript.toolState);
    return scriptPresentation(part, props.directory(), translate);
  });
  const toolTitle = () => script()?.title
    ?? (isTodoWriteTool(row().tool) ? t("chat.workStatus.section.tasks") : getToolMetadata(row().tool).displayName);
  const detail = computed((): ToolRowDetail | null => {
    const current = row();
    if (current.questionCount !== undefined) return null;
    const { input, metadata } = state();
    const ran = script();
    const justified = input?.description;
    if (ran) {
      const reason = inputText(justified);
      const text = reason ?? ran.detail;
      const issue = ran.issue || undefined;
      const running = ran.single ? 0 : ran.running;
      return text || issue || running ? { kind: reason ? "reason" : "text", text, issue, running } : null;
    }
    if (!current.expandable && current.tool !== "read") {
      const described = toolDescription(current.tool, input, metadata);
      if (described?.kind === "text") {
        const text = shortDescription(described.value);
        if (SEARCH_TOOLS.has(current.tool)) return { kind: "text", text: `"${text}"` };
        if (FETCH_TOOLS.has(current.tool)) return { kind: "link", text: described.value };
        if (isSkillTool(current.tool)) return { kind: "skill", text: described.value };
        return { kind: "text", text };
      }
    }
    if (isShellTool(current.tool)) {
      const command = inputText(input?.command);
      if (command) {
        const issue = current.shellMessage && current.status === "error" && !current.open
          ? getLastOutputLine(NativeTranscript.copyableToolOutput(current.partId) ?? "") : undefined;
        return { kind: "command", text: formatShellCommandPreview(command, props.directory(), inputText(input?.workdir) ?? undefined), issue };
      }
    }
    const reason = inputText(justified);
    if (!isShellTool(current.tool) && !isPatchTool(current.tool) && !isFileChangeTool(current.tool) && reason) {
      return { kind: "reason", text: reason };
    }
    const patched = patchedPath(current.tool, input, metadata, props.directory());
    if (patched) return { kind: "path", text: patched };
    const target = shownTarget();
    if (target) return { kind: current.tool === "read" || (fileTarget() !== null && !isPatchTool(current.tool)) ? "path" : "text", text: target };
    const described = description();
    return described ? { kind: "text", text: described } : null;
  });
  const busy = useBusyTitle(() => row().key, () => row().status === "running" || row().status === "pending", () => (row().expandable ? 300 : 1000));
  const fileGroups = computed(() => diffFiles().length > 1 ? diffFiles() : null);
  const headerDiffActions = () => row().open && row().hasDiff && !fileGroups();
  const mode = useToolDiffMode();
  const body = () => (
    <If when={isShellTool(row().tool) && !row().hasDiff && row().status !== "error"} else={
      <BlockBody onToggle={props.onToggle}>
        <If when={fileGroups()} else={
          <If when={row().hasDiff} else={<TranscriptToolDetails row={row()} directory={props.directory()} />}>
            <ToolDiffBody partId={row().partId} entry={diffFiles()[0]} mode={mode()} />
          </If>
        }>
          {(files) => <ApplyPatchBody partId={row().partId} directory={props.directory()}
            filePanelDirectory={props.filePanelDirectory?.()} entries={files()} />}
        </If>
      </BlockBody>
    }>
      {() => <ExpandedShell row={row} />}
    </If>
  );
  const patchEntries = computed(() => patchedFiles(row().tool, state().metadata, props.directory()));
  // SAFETY: without a guest presentation resolveToolIcon returns only its own IconName names.
  const toolIcon = () => resolveToolIcon(script()?.tool ?? row().tool).icon as IconName;
  const glyph = () => (
    <RowGlyph icon={toolIcon()} iconClass={TOOL_ICON_CLASS} open={row().open}
      expandable={row().expandable} error={row().status === "error"} class="h-5 text-foreground" />
  );
  const title = () => (
    <Text class={`${toolRowText()} shrink-0 font-normal transition-opacity duration-200 ${row().status === "error" ? "text-status-error" : "text-tools-description"} ${busy() ? "opacity-70" : ""}`}>
      {toolTitle()}
    </Text>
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
        class={`min-w-0 flex-1 flex-row items-center gap-1.5 rounded-xl py-1.5 ps-px sm:py-1 ${headerDiffActions() ? "" : "pe-2"} ${toolRowText()}`}
      >
        <If when={patchEntries()} else={<>
        {glyph()}
        {title()}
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
        <If when={row().duration}>
          {(duration) => <Text class={`${toolRowText()} shrink-0 tabular-nums text-muted-foreground`}>{duration()}</Text>}
        </If>
        <If when={row().runningSince}>
          {(start) => <ToolDuration start={start()} />}
        </If>
        <If when={row().subagent?.label}>
          {(label) => <Text class={`${toolRowText()} shrink-0 text-muted-foreground`}>{t(label() === "stopped" ? "chat.toolPart.background.stoppedLabel" : "chat.toolPart.background.label")}</Text>}
        </If>
        <If when={row().questionCount !== undefined}>
          <Text class={`${toolRowText()} min-w-0 shrink truncate text-tools-title`}>{t("chat.toolPart.questionsAsked", { count: row().questionCount ?? 0 })}</Text>
        </If>
        <If when={detail() || row().counts}><View class="min-w-0 flex-1 flex-row items-center gap-1">
          <If when={detail()}>{(shown) => <ToolDetail testID={`tool-detail-${row().partId}`} detail={shown()} showFileIcons={useUIStore((ui) => ui.showToolFileIcons)} compact={row().counts !== null}
            quiet={!row().expandable} onOpenSkill={(name) => openSkillSettings(name, props.directory())} />}</If>
          <If when={row().counts}>
            {(counts) => <DiffCount class={countText()} testID={`tool-counts-${row().partId}`} added={counts().added} removed={counts().removed ?? 0} hideZero={counts().removed === null} />}
          </If>
        </View></If>
        <If when={subagent.canStop()}>
          <SubagentStop testID={`tool-stop-${row().partId}`} onStop={subagent.stop} />
        </If>
        </>}>
          {(entries) => <PatchedFilesLine lead={<>{glyph()}{title()}</>} entries={entries()} metadata={state().metadata} testID={`tool-files-${row().partId}`} />}
        </If>
      </View>
      <If when={headerDiffActions()}>
        <View class="shrink-0 flex-row items-center gap-1 opacity-0 transition-opacity group-hover/tool:opacity-100 group-focus-within/tool:opacity-100 pointer-coarse:opacity-100">
          <ToolDiffActions partId={row().partId} file={diffFiles()[0]} directory={props.directory()}
            filePanelDirectory={props.filePanelDirectory?.()} mode={mode()} onModeChange={mode.set} />
        </View>
      </If>
      </View>
      <If when={isExecuteTool(row().tool)} else={<If when={row().open}>{body}</If>}>
        <Disclosure id={row().key} open={row().open}>{body()}</Disclosure>
      </If>
      <Each of={row().mcpApps ?? []} key={(app) => `${props.sessionID?.() ?? ""}:${row().partId}:${app.key}:${app.resourceUri}`}>
        {(app) => <McpAppRow view={app()} directory={props.directory()} sessionID={props.sessionID?.() ?? ""} />}
      </Each>
    </View>
  );
}

export function ReasoningRow(props: { row: () => Of<"reasoning">; onToggle: () => void }) {
  const row = props.row;
  return (
    <View style={indent(row().depth)}>
      <Guides depth={() => row().depth} />
      <If when={!row().inline}><View
        role="button"
        accessibilityLabel={t(row().open ? "chat.reasoningTrace.collapseAria" : "chat.reasoningTrace.expandAria")}
        accessibilityState={{ expanded: row().open }}
        onPress={props.onToggle}
        class={`group/tool w-full min-w-0 flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1 ${toolRowText()}`}
      >
        <RowGlyph icon="brain-ai-3" open={row().open} expandable class="h-3.5 text-tools-icon" />
        <Text class={`${toolRowText()} text-tools-description`}>{row().live ? `${t("chat.reasoningTrace.thinking")}…` : t("chat.reasoningTrace.thinking")}</Text>
        <If when={!row().open && !row().live && row().preview}>
          <Text class={`${toolRowText()} min-w-0 flex-1 truncate whitespace-nowrap text-tools-description`}>{row().preview}</Text>
        </If>
      </View></If>
      <Disclosure id={row().key} open={row().open} easeMs={REASONING_BODY_MS} fade>
        <ReasoningBody row={row} onToggle={props.onToggle} />
      </Disclosure>
    </View>
  );
}

function ReasoningBody(props: { row: () => Of<"reasoning">; onToggle: () => void }) {
  const row = props.row;
  const length = signal(0);
  return (
    <BlockBody onToggle={props.onToggle}>
      <ToolScrollableSection maxHeightClass="max-h-80" shadowSize={36} followKey={row().live ? String(length()) : undefined}>
        <View onLayout={({ bounds }) => length.set(bounds.size.height)}><ChatPartText partId={row().partId} variant="reasoning" /></View>
      </ToolScrollableSection>
    </BlockBody>
  );
}

export function TextRow(props: {
  row: () => Of<"text">;
  /** The phone transcript: the answer takes the mobile web's 16/26 prose. */
  phone?: boolean;
  peek?: boolean;
  tableExpansion?: TranscriptTableExpansion;
  search?: PartSearchStore;
  onSelect?: (text: string) => void;
  /** Draws the answer's UI blocks (openui-lang fences) and delivers their answers. */
  uiBlocks?: LiveUiBlocks;
  /** The gutter checkbox on the answer's opening text while the transcript selects messages. */
  selection?: () => RowSelection | null;
  selected?: TranscriptSelection;
}) {
  const view = signal<ViewRef | null>(null);
  effect(() => {
    const node = view();
    const key = props.row().key;
    if (node && props.selected?.anchorKey() === key) untracked(() => props.selected?.followAnchor(key, node));
  });
  const result = computed(() => {
    const row = props.row();
    const source = row.live ? null : NativeTranscript.finalizedResultSource(row.partId);
    return source ? parseGeneratedJsonResult(source) : null;
  });
  return (
    <View ref={(node: ViewRef) => view.set(node)} class={`group/answer-unit relative ${result() ? "my-4" : "my-1"}`} style={indent(props.row().depth)}>
      <SelectionTint group="answer" class="-inset-x-2.5 -bottom-1.5 -top-1 rounded-xl" selection={props.selection} />
      <SelectionMark kind="answer" selection={props.selection} showCheckbox={() => props.row().opensAnswer === true} />
      <If when={result()} else={
        <ChatPartText
          partId={props.row().partId}
          variant="assistant"
          phone={props.phone === true}
          peek={props.peek}
          tableExpansion={props.row().depth === 0 ? props.tableExpansion : undefined}
          search={props.search}
          uiBlocks={props.uiBlocks ? { blocks: props.uiBlocks, settled: () => !props.row().live } : undefined}
          onSelect={props.onSelect}
        />
      }>
        {(value) => <GeneratedJsonResultCard result={value()} testID="generated-json-result" />}
      </If>
    </View>
  );
}

export function FooterRow(props: { row: () => Of<"footer">; directory?: () => string; turn?: () => { sessionId: string | null; turnId?: string }; actions?: JSX.Element; errorOnly?: boolean }) {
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
      {props.errorOnly ? (props.turn?.().turnId ? <View class="h-2" /> : null) : <View class="mt-2 mb-1 select-none pb-2">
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
        <FooterChangedFiles files={() => props.row().changedFiles} directory={props.directory} turn={props.turn} />
      </View>}
    </>
  );
}
