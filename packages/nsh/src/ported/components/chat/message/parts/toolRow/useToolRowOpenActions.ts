import React from "react";
import { z } from "zod";

import type { MobileAppActions } from "@/apps/mobileAppContext";
import type { openApplyPatchFileInEditor } from "@/components/chat/message/parts/applyPatchEditorAction";
import type {
  getApplyPatchFilePath,
  getFirstChangedLineFromMetadata,
  getPrimaryDiffFromMetadata,
  getPrimaryToolPath,
  resolveToolQuickOpenTarget,
} from "@/components/chat/message/parts/toolDiffUtils";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import type { Metadata, ToolInput, ToolPart as ToolPartType } from "@/lib/opencode/model";
import { isEditTool, isPatchTool, isWriteTool, toolInputPath } from "@/lib/opencode/tools";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { useMobileAppActions } from "../../../../../../ui/mobile-app-scope";

export type ToolRowDiffUtils = {
  resolveToolQuickOpenTarget: typeof resolveToolQuickOpenTarget;
  getPrimaryToolPath: typeof getPrimaryToolPath;
  getPrimaryDiffFromMetadata: typeof getPrimaryDiffFromMetadata;
  getFirstChangedLineFromMetadata: typeof getFirstChangedLineFromMetadata;
  getApplyPatchFilePath: typeof getApplyPatchFilePath;
  openApplyPatchFileInEditor: typeof openApplyPatchFileInEditor;
};

type ToolRowOpenActionInput = {
  part: ToolPartType;
  normalizedPartTool: string;
  input: ToolInput | undefined;
  metadata: Metadata | undefined;
  currentDirectory: string;
  isTaskTool: boolean;
  onToggle: (toolId: string) => void;
  toolDiffUtils?: ToolRowDiffUtils;
};

export type ToolRowSelection = { readonly selectedText: string };

export type ToolRowKeyEvent = {
  key: string;
  target?: unknown;
  currentTarget?: unknown;
  preventDefault?: () => void;
  stopPropagation?: () => void;
};

export type ToolRowRuntime = {
  editor?: RuntimeAPIs["editor"];
  runtime: Pick<RuntimeAPIs["runtime"], "isVSCode">;
};

type Propagation = { stopPropagation(): void };

const optionalPath = z.string().optional();
const NO_PROPAGATION: Propagation = { stopPropagation: () => {} };
const NO_SELECTION: ToolRowSelection = { selectedText: "" };

const hasTextSelectionInside = (selection: ToolRowSelection) => selection.selectedText.length > 0;

const readQuickOpenTarget = (
  isTaskTool: boolean,
  toolName: string,
  input: ToolInput | undefined,
  metadata: Metadata | undefined,
  currentDirectory: string,
  toolDiffUtils: ToolRowDiffUtils | undefined,
) => {
  if (isTaskTool || !toolDiffUtils) return null;
  const target = toolDiffUtils.resolveToolQuickOpenTarget(toolName, input, metadata);
  if (!target) return null;
  return {
    absolutePath: toAbsoluteFilePath(currentDirectory, target.filePath),
    line: target.line,
    toolDiff: target.patch,
    toolName,
  };
};

export const createToolRowOpenActions = (
  args: ToolRowOpenActionInput,
  runtime: ToolRowRuntime | null,
  mobileActions: Pick<MobileAppActions, "openFiles"> | null,
  quickOpenTarget = readQuickOpenTarget(args.isTaskTool, args.normalizedPartTool || args.part.tool, args.input, args.metadata, args.currentDirectory, args.toolDiffUtils),
) => {
  const { part, normalizedPartTool, input, metadata, currentDirectory, isTaskTool, onToggle, toolDiffUtils } = args;
  const openApplyPatchFile = (file: Metadata, selection: ToolRowSelection, event: Propagation) => {
    if (!runtime?.editor) {
      return;
    }

    event.stopPropagation();
    if (hasTextSelectionInside(selection) || !toolDiffUtils) {
      return;
    }
    const rawPath = toolDiffUtils.getApplyPatchFilePath(file);
    const displayPath = rawPath ? getRelativePath(rawPath, currentDirectory) : "";
    toolDiffUtils.openApplyPatchFileInEditor({
      currentDirectory,
      diffLabel: `${displayPath} (changes)`,
      editor: runtime.editor,
      file,
      isVSCode: runtime.runtime.isVSCode,
    });
  };

  const handleMainClick = (event: Propagation) => {
    if (isTaskTool || !runtime?.editor) {
      onToggle(part.id);
      return;
    }

    let filePath: string | null | undefined;
    let targetLine: number | undefined;
    let toolDiff: string | undefined;
    if (isEditTool(normalizedPartTool)) {
      filePath = optionalPath.safeParse(input?.filePath || input?.file_path || input?.path || metadata?.filePath || metadata?.file_path || metadata?.path).data;
      if (filePath !== undefined && toolDiffUtils) {
        toolDiff = toolDiffUtils.getPrimaryDiffFromMetadata(normalizedPartTool, metadata, filePath);
        targetLine = toolDiffUtils.getFirstChangedLineFromMetadata(normalizedPartTool, metadata, filePath);
      }
    } else if (isPatchTool(normalizedPartTool)) {
      filePath = toolDiffUtils?.getPrimaryToolPath(normalizedPartTool, input, metadata) ?? null;
      if (filePath != null && toolDiffUtils) {
        toolDiff = toolDiffUtils.getPrimaryDiffFromMetadata(normalizedPartTool, metadata, filePath);
        targetLine = toolDiffUtils.getFirstChangedLineFromMetadata(normalizedPartTool, metadata, filePath);
      }
    } else if (isWriteTool(normalizedPartTool)) {
      filePath = toolInputPath(input);
    }

    if (filePath != null) {
      event.stopPropagation();
      const absolutePath = toAbsoluteFilePath(currentDirectory, filePath);
      if (runtime.runtime.isVSCode && toolDiff && (isEditTool(normalizedPartTool) || isPatchTool(normalizedPartTool))) {
        const label = `${getRelativePath(absolutePath, currentDirectory)} (changes)`;
        void runtime.editor.openDiff("", absolutePath, label, { line: targetLine, patch: toolDiff });
        return;
      }
      runtime.editor.openFile(absolutePath, targetLine);
    } else {
      onToggle(part.id);
    }
  };

  const handleMainRowClick = (selection: ToolRowSelection, event: Propagation) => {
    if (hasTextSelectionInside(selection)) return;
    handleMainClick(event);
  };

  const handleMainKeyDown = (event: ToolRowKeyEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    event.preventDefault?.();
    handleMainClick({ stopPropagation: () => event.stopPropagation?.() });
  };

  const openQuickTarget = () => {
    if (!quickOpenTarget) return;
    const { absolutePath, line, toolDiff, toolName } = quickOpenTarget;
    if (runtime?.editor) {
      if (runtime.runtime.isVSCode && toolDiff && (isEditTool(toolName) || isPatchTool(toolName))) {
        const label = `${getRelativePath(absolutePath, currentDirectory)} (changes)`;
        void runtime.editor.openDiff("", absolutePath, label, { line, patch: toolDiff });
        return;
      }
      runtime.editor.openFile(absolutePath, line);
      return;
    }
    const uiStore = useUIStore.getState();
    if (line !== undefined && Number.isFinite(line)) {
      uiStore.openContextFileAtLine(currentDirectory, absolutePath, Math.max(1, Math.trunc(line)), 1);
    } else {
      uiStore.openContextFile(currentDirectory, absolutePath);
    }
    mobileActions?.openFiles();
  };

  const handleQuickOpen = (event: Propagation) => {
    event.stopPropagation();
    openQuickTarget();
  };

  return { openApplyPatchFile, handleMainRowClick, handleMainKeyDown, quickOpenTarget, handleQuickOpen };
};

export const useToolRowOpenActions = (args: ToolRowOpenActionInput) => {
  const runtime = React.useContext(RuntimeAPIContext);
  const mobileActions = useMobileAppActions()();
  const { isTaskTool, input, metadata, currentDirectory, toolDiffUtils } = args;
  const toolName = args.normalizedPartTool || args.part.tool;
  const quickOpenTarget = React.useMemo(
    () => readQuickOpenTarget(isTaskTool, toolName, input, metadata, currentDirectory, toolDiffUtils),
    [isTaskTool, toolName, input, metadata, currentDirectory, toolDiffUtils],
  );
  const actions = createToolRowOpenActions(args, runtime, mobileActions, quickOpenTarget);
  return {
    ...actions,
    openApplyPatchFile: (file: Metadata, selection: ToolRowSelection = NO_SELECTION) =>
      actions.openApplyPatchFile(file, selection, NO_PROPAGATION),
    handleMainRowClick: (selection: ToolRowSelection = NO_SELECTION) => actions.handleMainRowClick(selection, NO_PROPAGATION),
    handleQuickOpen: () => actions.handleQuickOpen(NO_PROPAGATION),
  };
};
