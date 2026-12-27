import { computed, Text, View, type ViewRef } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { getPrimaryToolPath } from "@/components/chat/message/parts/toolDiffUtils";
import { getLastOutputLine } from "@/components/chat/message/parts/toolOutput";
import { scriptPresentation } from "@/components/chat/message/parts/toolRow/scriptPresentation";
import { formatShellCommandPreview } from "@/components/chat/message/parts/toolRow/shellCommandPreview";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import { openSkillSettings } from "@/components/sections/skills/openSkillSettings";
import { directoryKeyOn, locationOf } from "@/lib/locations/location";
import type { Message, ToolPart } from "@/lib/opencode/model";
import { isExecuteTool, isFileChangeTool, isPatchTool, isShellTool, isSkillTool, isTodoWriteTool, subagentAgent, toolDescription } from "@/lib/opencode/tools";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { getToolMetadata } from "@/lib/toolHelpers";
import { useUIStore } from "@/stores/useUIStore";

import { ChildOpensHere, openChildSession } from "../app/surfaces/open-child";
import { t, translate } from "../lib/i18n";
import { DiffCount } from "../ui/diff-count/diff-count";
import { Icon, type IconName } from "../ui/icon";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { Disclosure } from "../ui/motion/disclosure";
import { OpenSubtaskButton } from "../ui/open-subtask-button";
import { rowTooltip } from "../ui/row-tooltip";
import { BlockBody } from "../ui/tool-block-line";
import { ToolDuration } from "../ui/tool-duration";
import { ToolExpandedContent } from "../ui/tool-expanded-content";
import { getToolIcon, resolveToolIcon, TOOL_ICON_CLASS } from "../ui/tool-presentation";
import { ROW_ICON_BUTTON_CLASS, ROW_ICON_HIT_SLOP, toolRowText } from "../ui/tool-row-text";
import { TooltipView } from "../ui/tooltip-hold";
import { readToolState } from "./activity-summary";
import { CallStop } from "./call-stop";
import { ExpandedShell } from "./ExpandedShell";
import { countText } from "./FoldLabel";
import { createGuestCall, GuestCallBody } from "./guest-tool-call";
import { McpAppRow } from "./McpAppRows";
import { patchedFiles, PatchedFilesLine, patchedPath } from "./patched-files";
import { scriptPart } from "./script-part";
import { createShellCall } from "./shell-call";
import { createSubagentCall } from "./subagent-call";
import { ApplyPatchBody, ToolDiffActions, ToolDiffBody, toolDiffEntries, useToolDiffMode } from "./tool-diff-rows";
import { FETCH_TOOLS, inputText, SEARCH_TOOLS, shortDescription, ToolDetail, useBusyTitle, type ToolRowDetail } from "./tool-row-detail";
import { Guides, indent, RowGlyph, type Of } from "./transcript-row-parts";
import { ScriptDetailsBody, TranscriptToolDetails } from "./TranscriptToolDetails";

export function ToolRow(props: {
  row: () => Of<"tool">;
  sessionID?: () => string;
  siblingCalls?: () => readonly ToolPart[];
  notices?: () => readonly Message[];
  working?: () => boolean;
  directory: () => string;
  filePanelDirectory?: () => string;
  onToggle: () => void;
  onInspect?: () => void;
}) {
  const shell = createShellCall({ row: props.row, sessionID: props.sessionID, directory: props.directory, notices: props.notices });
  const row = shell.row;
  let header: ViewRef | undefined;
  const mobileActions = useMobileAppActions();
  const state = computed(() => readToolState(NativeTranscript.toolState, row().partId));
  const guest = createGuestCall(row, () => props.sessionID?.() ?? "");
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
    const current = row();
    return isExecuteTool(current.tool) && !guest.call() ? scriptPresentation(scriptPart(current, false), props.directory(), translate) : undefined;
  });
  const toolTitle = () => guest.header()?.title ?? script()?.title
    ?? (isTodoWriteTool(row().tool) ? t("chat.workStatus.section.tasks") : getToolMetadata(row().tool).displayName);
  const detail = computed((): ToolRowDetail | null => {
    const current = row();
    if (current.questionCount !== undefined) return null;
    const { input, metadata } = state();
    const ran = script();
    const called = guest.call();
    const subtitle = guest.header()?.subtitle;
    if (subtitle) return { kind: "text", text: subtitle };
    if (called?.script) {
      const { tool, state: { input: given } } = called.part;
      const reason = inputText(given.description);
      if (reason) return { kind: "reason", text: reason };
      const described = toolDescription(tool, given, metadata);
      return described?.kind === "text" ? { kind: "text", text: described.value } : null;
    }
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
  const diffBody = () => (
    <If when={fileGroups()} else={<ToolDiffBody partId={row().partId} entry={diffFiles()[0]} mode={mode()} />}>
      {(files) => <ApplyPatchBody partId={row().partId} directory={props.directory()}
        filePanelDirectory={props.filePanelDirectory?.()} entries={files()} onInspect={props.onInspect} />}
    </If>
  );
  const guestBody = () => (
    <If when={guest.call()}>
      {(call) => (
        <BlockBody onToggle={props.onToggle}>
          <GuestCallBody call={call()} partId={row().partId} directory={props.directory()} onInspect={() => props.onInspect?.()} />
        </BlockBody>
      )}
    </If>
  );
  const scriptBody = () => (
    <BlockBody onToggle={props.onToggle}>
      <ScriptDetailsBody row={row()} sessionId={props.sessionID?.() ?? ""} directory={props.directory()} onInspect={() => props.onInspect?.()}
        changes={<If when={row().hasDiff && diffFiles().length > 0}>{diffBody()}</If>} />
    </BlockBody>
  );
  const body = () => (
    <If when={isShellTool(row().tool) && !row().hasDiff && (row().shell || row().status !== "error")} else={
      <BlockBody onToggle={props.onToggle}>
        <If when={row().hasDiff} else={<TranscriptToolDetails row={row()} sessionId={props.sessionID?.() ?? ""} directory={props.directory()} />}>
          {diffBody()}
        </If>
      </BlockBody>
    }>
      {() => (
        <If when={row().shell} else={<ExpandedShell row={row} />}>
          {() => {
            const part = computed(shell.part);
            return (
              <BlockBody onToggle={props.onToggle}>
                <ToolExpandedContent part={part()} state={part().state} currentDirectory={props.directory()} isExpanded presentation={null} headerActionsSlot={null} />
              </BlockBody>
            );
          }}
        </If>
      )}
    </If>
  );
  const patchEntries = computed(() => patchedFiles(row().tool, state().metadata, props.directory()));
  // SAFETY: without a guest presentation resolveToolIcon returns only its own IconName names.
  const toolIcon = () => resolveToolIcon(script()?.tool ?? row().tool).icon as IconName;
  const guestIcon = () => {
    const call = guest.call();
    return call ? getToolIcon(call.part.tool, call.rule, getRuntimeUrlResolver().authenticatedAsset) : null;
  };
  const glyph = () => (
    <RowGlyph icon={toolIcon()} art={guestIcon()} iconClass={TOOL_ICON_CLASS} open={row().open}
      expandable={row().expandable} error={row().status === "error"} class="h-5 text-foreground/90" />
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
        class={`min-w-0 flex-1 flex-row items-center gap-1.5 rounded-xl py-1.5 ps-px sm:py-1 max-[1025px]:pointer-coarse:min-h-9 ${headerDiffActions() ? "" : "pe-2"} ${toolRowText()}`}
      >
        <If when={patchEntries()} else={<>
        {glyph()}
        {title()}
        <If when={fileTarget() && props.directory()}>
          <TooltipView closeOnLift role="button" accessibilityLabel={t("chat.toolPart.openFile")}
            onPress={openChangedFile} tooltip={rowTooltip(t("chat.toolPart.openFile"))}
            class={ROW_ICON_BUTTON_CLASS} hitSlop={ROW_ICON_HIT_SLOP}>
            <Icon name="external-link" class="size-3" />
          </TooltipView>
        </If>
        <If when={taskSession()}>
          {(id) => <OpenSubtaskButton sessionId={id()} agent={taskAgent()} agentLabel={taskAgent().charAt(0).toUpperCase() + taskAgent().slice(1)}
            isMobile={useUIStore((ui) => ui.isMobile)} openSubtask={openSubtask} />}
        </If>
        <If when={guest.call()?.script ? null : row().duration}>
          {(duration) => <Text class={`${toolRowText()} shrink-0 tabular-nums text-muted-foreground`}>{duration()}</Text>}
        </If>
        <If when={row().runningSince}>
          {(start) => <ToolDuration start={start()} />}
        </If>
        <If when={(row().subagent ?? row().shell)?.label}>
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
          <CallStop testID={`tool-stop-${row().partId}`} label={t("chat.toolPart.subagent.stop")} onStop={subagent.stop} />
        </If>
        <If when={shell.canStop()}>
          <CallStop testID={`tool-stop-${row().partId}`} label={t("chat.toolPart.background.stop")} onStop={shell.stop} />
        </If>
        </>}>
          {(entries) => <PatchedFilesLine lead={<>{glyph()}{title()}</>} entries={entries()} metadata={state().metadata} testID={`tool-files-${row().partId}`} />}
        </If>
      </View>
      <If when={headerDiffActions()}>
        <View class="shrink-0 flex-row items-center gap-1 opacity-0 transition-opacity group-hover/tool:opacity-100 group-focus-within/tool:opacity-100 pointer-coarse:opacity-100">
          <ToolDiffActions partId={row().partId} file={diffFiles()[0]} directory={props.directory()}
            filePanelDirectory={props.filePanelDirectory?.()} mode={mode()} onModeChange={mode.set} onInspect={props.onInspect} />
        </View>
      </If>
      </View>
      <If when={isExecuteTool(row().tool)} else={<If when={row().open}><If when={guest.drawsBody()} else={body()}>{guestBody()}</If></If>}>
        <Disclosure id={row().key} open={row().open}><If when={guest.drawsBody()} else={scriptBody()}>{guestBody()}</If></Disclosure>
      </If>
      <Each of={row().mcpApps ?? []} key={(app) => `${props.sessionID?.() ?? ""}:${row().partId}:${app.key}:${app.resourceUri}`}>
        {(app) => <McpAppRow view={app()} directory={props.directory()} sessionID={props.sessionID?.() ?? ""} />}
      </Each>
    </View>
  );
}
