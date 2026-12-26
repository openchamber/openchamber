import React from 'react';
import { createPortal } from 'react-dom';
import { guestToolHeaderReadsOutput, type GuestToolRule } from '@/lib/guests/tool-presentation';
import { useChatTranscriptDirectory } from '../../../chatColumnSession';
import { useToolContentCompletion } from '@/hooks/useToolContentCompletion';
import { ToolRowBody } from '../../../message/parts/toolRow/ToolRowBody';
import { hasNavigationError } from '../../../message/parts/toolRenderUtils';
import { ToolPartErrorBoundary } from '../../../message/parts/toolRow/ToolPartErrorBoundary';
import type { ToolRowContentProps } from '../../../message/parts/toolRow/types';
import { toolDisplayName } from '../../../message/parts/toolRow/toolDescriptions';
import { normalizeToolName } from '@/lib/opencode/tools';
import type { NativeContext } from '../types';
import { BackgroundShellToolPartContent } from '../../../message/parts/toolRow/BackgroundShellToolPartContent';
import { ShellToolPartContent } from '../../../message/parts/toolRow/ShellToolPartContent';
import { SubagentToolPartContent } from '../../../message/parts/toolRow/SubagentToolPartContent';

export type ToolController = { kind: 'background'; shellID: string } | { kind: 'subagent' } | { kind: 'shell' };

export function ToolBoundary({ children, part, context: { i18n: { t } }, fallback }: React.PropsWithChildren<{
    part: ToolRowContentProps['part'];
    context: NativeContext;
    fallback?: { host: HTMLElement; onFailureChange: (failed: boolean) => void };
}>) {
    const toolName = normalizeToolName(part.tool) || 'tool';
    return (
        <ToolPartErrorBoundary
            displayName={toolDisplayName(toolName, t)}
            errorLabel={t('chat.toolPart.error')}
            resetKey={part}
            toolName={toolName}
            onFailureChange={fallback?.onFailureChange}
            renderFallback={fallback && ((content) => createPortal(content, fallback.host))}
        >
            {children}
        </ToolPartErrorBoundary>
    );
}

export function ToolControllerIsland({ controller, Content, ...props }: ToolRowContentProps & {
    controller: ToolController;
    Content: React.ComponentType<ToolRowContentProps>;
}) {
    switch (controller.kind) {
        case 'background': return <BackgroundShellToolPartContent {...props} shellID={controller.shellID} Content={Content} />;
        case 'subagent': return <SubagentToolPartContent {...props} Content={Content} />;
        case 'shell': return <ShellToolPartContent {...props} Content={Content} />;
    }
}

export function ExpandedToolIsland({ part, scriptSource, directory, onToggle, onInspect, onShowPopup, presentation, headerActionsSlot }: {
    scriptSource?: ToolRowContentProps['part'];
    part: ToolRowContentProps['part'];
    directory: string;
    onToggle: () => void;
    onInspect: () => void;
    onShowPopup?: ToolRowContentProps['onShowPopup'];
    presentation: GuestToolRule | null;
    headerActionsSlot: HTMLElement | null;
}) {
    const storeDirectory = useChatTranscriptDirectory();
    const needsOutput = !hasNavigationError(part.tool, part.state.status) || (presentation !== null && guestToolHeaderReadsOutput(presentation));
    const completion = useToolContentCompletion(part, needsOutput, storeDirectory ?? undefined);
    return <ToolRowBody
        scriptSource={scriptSource}
        part={part}
        state={part.state}
        currentDirectory={directory}
        isExpanded
        onShowPopup={onShowPopup}
        presentation={presentation}
        headerActionsSlot={headerActionsSlot}
        delegateHeaderTooltips
        onToggle={onToggle}
        onInspect={onInspect}
        completion={completion}
    />;
}

export function GuestHeaderContentCompletion({ part, presentation }: { part: ToolRowContentProps['part']; presentation: GuestToolRule }) {
    const storeDirectory = useChatTranscriptDirectory();
    useToolContentCompletion(part, guestToolHeaderReadsOutput(presentation), storeDirectory ?? undefined);
    return null;
}
