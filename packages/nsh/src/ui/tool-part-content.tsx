import { effect, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { formatShellCommandPreview, tokenizeShellCommand } from "@/components/chat/message/parts/toolRow/shellCommandPreview";
import type { ToolRowContentProps, ToolStateWithMetadata } from "@/components/chat/message/parts/toolRow/types";
import type { ToolContentCompletion } from "@/hooks/useToolContentCompletion";
import { renderGuestToolHeader } from "@/lib/guests/tool-presentation";
import type { GuestToolRule } from "@/lib/guests/tool-presentation";
import type { Metadata } from "@/lib/opencode/model";
import { toolContentShellChars } from "@/lib/opencode/toolContentShells";
import {
  executeNamespace, isEditTool, isExecuteTool, isPatchTool, isShellTool, isSubagentTool,
  isTodoWriteTool, isWriteTool, normalizeToolName, subagentAgent, toolDescription,
} from "@/lib/opencode/tools";
import { getRelativeFilePath } from "@/lib/path-utils";
import { getToolMetadata } from "@/lib/toolHelpers";
import { useUIStore } from "@/stores/useUIStore";
import { z } from "zod";

import { ApplyPatchFileButtons } from "./apply-patch-file-buttons";
import type { ApplyPatchFileEntry } from "./apply-patch-file-buttons";
import { Button } from "./button";
import { DiffCount } from "./diff-count/diff-count";
import { Icon } from "./icon";
import { MinDurationShineText } from "./min-duration-shine-text";
import { OpenSubtaskButton } from "./open-subtask-button";
import { Text as AnimatedText } from "./text";
import { renderAnimatedPathWithIcon } from "./tool-path-rendering";
import { getToolIcon } from "./tool-presentation";
import { touchType } from "../host/touch-type";
import { ToolRowBody } from "./tool-row-body";
import { ROW_ICON_BUTTON_CLASS, ROW_ICON_HIT_SLOP, toolRowText } from "./tool-row-text";
import { ToolDuration } from "./tool-duration";
import { rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";
import { t } from "../lib/i18n";
import { typography } from "./typography";

type RowSummary = {
  description: string;
  descriptionPath?: string | null;
  displayName?: string;
  guestSubtitle?: string | null;
  diffStats?: { added: number; removed: number } | null;
  writeLineCount?: number | null;
};

export type ToolPartContentProps = ToolRowContentProps & {
  currentDirectory?: string;
  presentation?: GuestToolRule | null;
  summary?: RowSummary;
  completion?: ToolContentCompletion;
  openMainTarget?: () => void;
  openQuickTarget?: () => void;
  openApplyPatchFile?: (file: Metadata) => void;
  patchFileEntries?: readonly ApplyPatchFileEntry[];
  authenticatedAsset?: (path: string) => string;
  onExpandIntent?: (row: ViewRef | null) => void;
  durationText?: string;
  openSubtask?: (sessionId: string, label: string) => void;
  testID?: string;
};

const FINAL = new Set(["completed", "error", "aborted", "failed", "timeout", "cancelled"]);
const WHOLE = { status: "whole" } as const;
const WAITING = { status: "loading", showProgress: false } as const;
const text = z.string().optional();
type ShellTokenKind = ReturnType<typeof tokenizeShellCommand>[number]["kind"];
const TOKEN_CLASS = {
  plain: "",
  command: "text-tool-shell-command",
  keyword: "text-tool-shell-keyword",
  string: "text-tool-shell-string",
  variable: "text-tool-shell-variable",
  flag: "text-tool-shell-flag",
  operator: "text-tools-description",
  comment: "text-tools-description",
} satisfies Record<ShellTokenKind, string>;


export function ToolPartContent(props: ToolPartContentProps) {
  let row: ViewRef | null = null;
  const mountBody = signal(props.isExpanded);
  const headerActions = signal<JSX.Element | null>(null);
  const localStart = signal(Date.now());
  effect(() => {
    void props.part.id;
    localStart.set(Date.now());
  });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const state = (): ToolStateWithMetadata => props.part.state;
  const tool = () => normalizeToolName(props.part.tool);
  const task = () => isSubagentTool(tool());
  const active = () => !FINAL.has(state().status);
  const error = () => ["error", "failed"].includes(state().status);
  const directory = () => props.currentDirectory ?? "";
  const expanded = () => props.isExpanded;
  const files = () => state().metadata?.files;
  const multi = () => {
    const entries = files();
    return isPatchTool(tool()) && Array.isArray(entries) && entries.length > 1;
  };
  const animate = () => props.animateTailText ?? true;
  const showIcons = () => useUIStore((s) => s.showToolFileIcons);
  const toggle = () => {
    if (!expanded()) props.onExpandIntent?.(row);
    props.onToggle(props.part.id);
  };
  const activate = () => {
    if (!multi() && !task() && props.openMainTarget) props.openMainTarget();
    else toggle();
  };

  effect(() => {
    if (!expanded()) {
      mountBody.set(false);
      headerActions.set(null);
      return;
    }
    let second: ReturnType<typeof requestAnimationFrame> | undefined;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => mountBody.set(true));
    });
    return () => {
      cancelAnimationFrame(first);
      if (second !== undefined) cancelAnimationFrame(second);
    };
  });

  const rowTool = () => (isExecuteTool(props.part.tool) ? executeNamespace(state().metadata) : undefined) ?? (tool() || props.part.tool);
  const builtInSummary = (): RowSummary => {
    if (props.summary) return props.summary;
    const { input, metadata } = state();
    const command = text.safeParse(input?.command).data;
    if (isShellTool(tool()) && command?.trim()) {
      const workdir = text.safeParse(input?.workdir).data;
      return { description: formatShellCommandPreview(command, directory(), workdir) };
    }
    const described = toolDescription(tool(), input, metadata);
    if (described?.kind === "path") {
      const path = getRelativeFilePath(described.value, directory());
      return { description: path, descriptionPath: path };
    }
    if (described?.kind === "text") return { description: described.value };
    if (described?.kind === "questions") return { description: t("chat.toolPart.questionsAsked", { count: described.count }) };
    if (described?.kind === "files") return { description: t("chat.toolPart.filesCount", { count: described.count }) };
    return { description: "" };
  };
  const guestHeader = () => {
    const rule = props.presentation;
    if (!rule) return null;
    const { input, output, metadata } = state();
    return renderGuestToolHeader(rule, { input, output, metadata });
  };
  const description = (): RowSummary => {
    const summary = builtInSummary();
    return { ...summary, guestSubtitle: summary.guestSubtitle ?? guestHeader()?.subtitle };
  };
  const title = () => props.summary?.displayName ?? guestHeader()?.title
    ?? (isTodoWriteTool(rowTool()) ? t("chat.workStatus.section.tasks") : getToolMetadata(rowTool()).displayName);
  const justification = (summary: RowSummary) => {
    if (summary.guestSubtitle || isShellTool(tool()) || isPatchTool(tool()) || (summary.descriptionPath && (isEditTool(tool()) || isWriteTool(tool())))) return null;
    const raw = text.safeParse(state().input?.description).data;
    return raw?.trim() ? raw : null;
  };

  const glyph = () => (
    <View class="relative h-5 w-3.5 shrink-0 items-center justify-center">
      <View class={`absolute inset-0 items-center justify-center transition-opacity ${error() ? "text-status-error" : "text-tools-icon"} ${expanded() ? "opacity-0" : "group-hover/tool:opacity-0"}`}>
        {getToolIcon(rowTool(), props.presentation, props.authenticatedAsset)}
      </View>
      <View class={`absolute inset-0 items-center justify-center transition-opacity ${expanded() ? "opacity-100" : "opacity-0 group-hover/tool:opacity-100"}`}>
        <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class="size-3.5" />
      </View>
    </View>
  );
  const heading = () => (
    <MinDurationShineText active={active() && !error()} title={multi() ? undefined : title()} minDurationMs={300}
      class={`${toolRowText()} shrink-0 font-normal ${error() ? "text-status-error" : "text-tools-description"}`}>
      <Text>{title()}</Text>
    </MinDurationShineText>
  );
  const bodyDescription = () => {
    const summary = description();
    const detail = summary.guestSubtitle ?? summary.description;
    const reason = justification(summary);
    const failure = error() && !expanded() ? props.failureReason : undefined;
    return (
      <View class={`min-w-0 shrink flex-1 flex-row items-center gap-1 text-tools-description ${toolRowText()}`}>
        <View class="min-w-0 shrink flex-1 flex-row items-center gap-1">
          {reason ? <Text class={`min-w-0 shrink truncate ${toolRowText()}`} tooltip={rowTooltip(<Text>{reason}</Text>)}>{reason}</Text> : null}
          {!reason && detail ? (
            summary.descriptionPath && summary.descriptionPath === detail
              ? renderAnimatedPathWithIcon(summary.descriptionPath, animate(), false, showIcons(), toolRowText(), part("path"))
              : isShellTool(tool()) && !summary.guestSubtitle
                ? <Text class={`min-w-0 shrink truncate text-tools-title ${toolRowText()}`} tooltip={rowTooltip(<Text>{detail}</Text>)}>
                    {tokenizeShellCommand(detail).map((token) => <Text class={TOKEN_CLASS[token.kind]}>{token.text}</Text>)}
                  </Text>
                : <View class="min-w-0 shrink" tooltip={rowTooltip(<Text>{detail}</Text>)}>
                    <AnimatedText variant={animate() ? "generate-effect" : "static"} class={`min-w-0 shrink truncate text-tools-title ${toolRowText()}`}>{detail}</AnimatedText>
                  </View>
          ) : null}
          {failure ? <>
            {reason || detail ? <Text accessibilityElementsHidden class="shrink-0 text-muted-foreground/60">·</Text> : null}
            <Text testID={part("failure")} class="max-w-[50%] shrink-0 truncate text-status-error" tooltip={rowTooltip(<Text>{failure}</Text>)}>{failure}</Text>
          </> : null}
          {summary.diffStats ? <DiffCount added={summary.diffStats.added} removed={summary.diffStats.removed} class={touchType() ? toolRowText() : typography("meta")} /> : null}
          {summary.writeLineCount ? <DiffCount added={summary.writeLineCount} removed={0} hideZero class={touchType() ? toolRowText() : typography("meta")} /> : null}
        </View>
        {props.header?.stop ? (
          <TooltipView closeOnLift tooltip={rowTooltip(<Text>{props.header.stop.ariaLabel}</Text>)}>
            <Button testID={part("stop")} variant="ghost" size="xs" accessibilityLabel={props.header.stop.ariaLabel}
              onPress={props.header.stop.onStop} class="-my-0.5 shrink-0 flex-row text-status-error hover:text-status-error">
              <Icon name="stop" class="size-3" /><Text>{t("chat.toolPart.background.stopLabel")}</Text>
            </Button>
          </TooltipView>
        ) : null}
        {headerActions() ? <View class="-my-0.5 shrink-0 flex-row items-center gap-1 opacity-0 transition-opacity group-hover/tool:opacity-100 group-focus-within/tool:opacity-100 pointer-coarse:opacity-100">{headerActions()}</View> : null}
      </View>
    );
  };

  return (
    <View testID={props.testID} ref={(node) => { row = node; }}>
      <View testID={part("header")} role="button" onPress={activate}
        class={`group/tool flex-row gap-1.5 rounded-xl pe-2 ps-px py-1.5 sm:py-1 max-[1025px]:pointer-coarse:min-h-9 ${multi() ? "flex-wrap items-start" : "items-center"}`}>
        {multi() ? (
          <View class="w-full min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
            <View class="h-5 shrink-0 flex-row items-center gap-1.5">{glyph()}{heading()}</View>
            <ApplyPatchFileButtons currentDirectory={directory()} metadata={state().metadata} animate={animate()}
              testID={part("patch")} showFileIcons={showIcons()} textClass={toolRowText()} fileEntries={props.patchFileEntries}
              openDiffLabel={t("chat.toolPart.openFileDiff")} onFileClick={props.openApplyPatchFile} />
          </View>
        ) : (
          <>
            <View class="flex-row shrink-0 items-center gap-1.5">
              <View testID={part("toggle")} class="cursor-pointer" focusable={false} onPress={toggle}>{glyph()}</View>
              <View class={`min-w-0 flex-1 flex-row items-center ${props.openQuickTarget || props.subagentSessionId ? "gap-1" : "gap-2"}`}>
                {heading()}
                {props.openQuickTarget ? (
                  <TooltipView closeOnLift testID={part("quick-open")} role="button" accessibilityLabel={t("chat.toolPart.openFile")}
                    onPress={props.openQuickTarget} tooltip={rowTooltip(<Text>{t("chat.toolPart.openFile")}</Text>)}
                    class={ROW_ICON_BUTTON_CLASS} hitSlop={ROW_ICON_HIT_SLOP}>
                    <Icon name="external-link" class="size-3" />
                  </TooltipView>
                ) : null}
                {props.subagentSessionId ? <OpenSubtaskButton sessionId={props.subagentSessionId} agent={subagentAgent(state().input)} openSubtask={props.openSubtask} isMobile={props.isMobile} /> : null}
              </View>
              {(isShellTool(tool()) || task() || props.part.tool === "openchamber_image") && !props.header?.durationUnknown
                && (active() || state().time?.start !== undefined || props.durationText !== undefined) ? (
                  <ToolDuration start={state().time?.start ?? localStart()} end={active() ? undefined : state().time?.end} value={props.durationText} />
                ) : null}
              {props.header?.label ? <Text class={`shrink-0 text-muted-foreground ${toolRowText()}`}>{t(props.header.label === "stopped"
                ? "chat.toolPart.background.stoppedLabel" : "chat.toolPart.background.label")}</Text> : null}
            </View>
            {bodyDescription()}
          </>
        )}
      </View>
      {mountBody() && expanded() ? (
        <ToolRowBody part={props.part} state={props.part.state} currentDirectory={directory()}
          isExpanded={expanded()} onShowPopup={props.onShowPopup} presentation={props.presentation ?? null}
          headerActionsSlot={(render: () => JSX.Element) => {
            headerActions.set(render());
            return () => headerActions.set(null);
          }}
          completion={props.completion ?? (toolContentShellChars(props.part) === null ? WHOLE : WAITING)} onToggle={toggle} />
      ) : null}
    </View>
  );
}
