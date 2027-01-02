import React from 'react';
import { z } from 'zod';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { Metadata, ToolInput, ToolPart as ToolPartType } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { toAbsoluteFilePath } from '@/lib/path-utils';
import { hasTextSelectionInside } from '@/lib/textSelection';
import { isEditTool, isPatchTool, isWriteTool, toolInputPath } from '@/lib/opencode/tools';
import { getApplyPatchFilePath, getFirstChangedLineFromMetadata, getPrimaryDiffFromMetadata, getPrimaryToolPath, resolveToolQuickOpenTarget } from '../toolDiffUtils';
import { openApplyPatchFileInEditor } from '../applyPatchEditorAction';
import { toolEditorPatch } from '../../../lib/toolChanges';
import { getRelativePath } from './toolPaths';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { MobileAppActions } from '@/apps/mobileAppContext';

type ToolRowOpenActionInput = {
    part: ToolPartType;
    normalizedPartTool: string;
    input: ToolInput | undefined;
    metadata: Metadata | undefined;
    currentDirectory: string;
    isTaskTool: boolean;
    onToggle: (toolId: string) => void;
};
const optionalPath = z.string().optional();

const readQuickOpenTarget = (isTaskTool: boolean, toolName: string, input: ToolInput | undefined, metadata: Metadata | undefined, currentDirectory: string) => {
    if (isTaskTool) return null;
    const target = resolveToolQuickOpenTarget(toolName, input, metadata);
    if (!target) return null;
    return {
        absolutePath: toAbsoluteFilePath(currentDirectory, target.filePath),
        line: target.line,
        toolDiff: target.patch,
        toolName,
    };
};

type ToolRowRuntime = {
    editor?: RuntimeAPIs['editor'];
    runtime: Pick<RuntimeAPIs['runtime'], 'isVSCode'>;
};

export const createToolRowOpenActions = (
    args: ToolRowOpenActionInput,
    runtime: ToolRowRuntime | null,
    mobileActions: MobileAppActions | null,
    quickOpenTarget = readQuickOpenTarget(args.isTaskTool, args.normalizedPartTool || args.part.tool, args.input, args.metadata, args.currentDirectory),
) => {
    const { part, normalizedPartTool, input, metadata, currentDirectory, isTaskTool, onToggle } = args;
    const openApplyPatchFile = (file: Metadata, element: HTMLElement, event: { stopPropagation(): void }) => {
        if (!runtime?.editor) {
            return;
        }

        event.stopPropagation();
        if (hasTextSelectionInside(element)) {
            return;
        }
        const rawPath = getApplyPatchFilePath(file);
        const displayPath = rawPath ? getRelativePath(rawPath, currentDirectory) : '';
        openApplyPatchFileInEditor({
            currentDirectory,
            diffLabel: `${displayPath} (changes)`,
            editor: runtime.editor,
            file,
            isVSCode: runtime.runtime.isVSCode,
        });
    };

    const handleMainClick = (e: { stopPropagation: () => void }) => {
        if (isTaskTool || !runtime?.editor) {
            onToggle(part.id);
            return;
        }

        let filePath: string | null | undefined;
        let targetLine: number | undefined;
        let toolDiff: string | undefined;
        if (isEditTool(normalizedPartTool)) {
            filePath = optionalPath.safeParse(input?.filePath || input?.file_path || input?.path || metadata?.filePath || metadata?.file_path || metadata?.path).data;
            if (filePath !== undefined) {
                toolDiff = getPrimaryDiffFromMetadata(normalizedPartTool, metadata, filePath);
                targetLine = getFirstChangedLineFromMetadata(normalizedPartTool, metadata, filePath);
            }
        } else if (isPatchTool(normalizedPartTool)) {
            filePath = getPrimaryToolPath(normalizedPartTool, input, metadata);
            if (filePath != null) {
                toolDiff = getPrimaryDiffFromMetadata(normalizedPartTool, metadata, filePath);
                targetLine = getFirstChangedLineFromMetadata(normalizedPartTool, metadata, filePath);
            }
        } else if (isWriteTool(normalizedPartTool)) {
            filePath = toolInputPath(input);
        }

        if (filePath != null) {
            e.stopPropagation();
            const absolutePath = toAbsoluteFilePath(currentDirectory, filePath);
            if (runtime.runtime.isVSCode && toolDiff && (isEditTool(normalizedPartTool) || isPatchTool(normalizedPartTool))) {
                const label = `${getRelativePath(absolutePath, currentDirectory)} (changes)`;
                void runtime.editor.openDiff('', absolutePath, label, { line: targetLine, patch: toolEditorPatch(part, toolDiff) });
                return;
            }
            runtime.editor.openFile(absolutePath, targetLine);
        } else {
            onToggle(part.id);
        }
    };

    const handleMainRowClick = (element: HTMLElement, event: { stopPropagation(): void }) => {
        if (hasTextSelectionInside(element)) return;
        handleMainClick(event);
    };

    const handleMainKeyDown = (event: Pick<KeyboardEvent, 'target' | 'currentTarget' | 'key' | 'preventDefault' | 'stopPropagation'>) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== 'Enter' && event.key !== ' ') {
            return;
        }
        event.preventDefault();
        handleMainClick(event);
    };

    const openQuickTarget = () => {
        if (!quickOpenTarget) return;
        const { absolutePath, line, toolDiff, toolName } = quickOpenTarget;
        if (runtime?.editor) {
            if (runtime.runtime.isVSCode && toolDiff && (isEditTool(toolName) || isPatchTool(toolName))) {
                const label = `${getRelativePath(absolutePath, currentDirectory)} (changes)`;
                void runtime.editor.openDiff('', absolutePath, label, { line, patch: toolEditorPatch(part, toolDiff) });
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

    const handleQuickOpen = (event: { stopPropagation(): void }) => {
        event.stopPropagation();
        openQuickTarget();
    };

    return { openApplyPatchFile, handleMainRowClick, handleMainKeyDown, quickOpenTarget, handleQuickOpen };
};

export const useToolRowOpenActions = (args: ToolRowOpenActionInput) => {
    const runtime = React.useContext(RuntimeAPIContext);
    const mobileActions = useMobileAppActions();
    const { isTaskTool, input, metadata, currentDirectory } = args;
    const toolName = args.normalizedPartTool || args.part.tool;
    const quickOpenTarget = React.useMemo(
        () => readQuickOpenTarget(isTaskTool, toolName, input, metadata, currentDirectory),
        [isTaskTool, toolName, input, metadata, currentDirectory],
    );
    const actions = createToolRowOpenActions(args, runtime, mobileActions, quickOpenTarget);
    return {
        ...actions,
        openApplyPatchFile: (file: Metadata, event: React.MouseEvent<HTMLButtonElement>) =>
            actions.openApplyPatchFile(file, event.currentTarget, event),
        handleMainRowClick: (event: React.MouseEvent<HTMLDivElement>) => actions.handleMainRowClick(event.currentTarget, event),
    };
};
