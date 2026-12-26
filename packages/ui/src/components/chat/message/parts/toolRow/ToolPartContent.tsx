import React from 'react';
import { z } from 'zod';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { cn } from '@/lib/utils';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { Icon } from '@/components/icon/Icon';
import { MinDurationShineText } from '../MinDurationShineText';
import { getToolIcon } from '../toolPresentation';
import { hasNavigationError } from '../toolRenderUtils';
import { guestToolHeaderReadsOutput, renderGuestToolHeader, useGuestToolPresentation } from '@/lib/guests/tool-presentation';
import { useGuestToolAccents } from '@/lib/guests/useGuestToolAccents';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { dispatchRowExpand } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { shellTitleFromCallInput } from '@/lib/opencode/background-shell';
import { isEditTool, isPatchTool, isShellTool, isSubagentTool, subagentAgent, isWriteTool, normalizeToolName } from '@/lib/opencode/tools';
import { scriptPresentation } from './scriptPresentation';
import { Reveal } from './ScriptBody';
import { isExecuteTool } from '@/lib/opencode/tools';
import { ApplyPatchFileButtons } from '../ApplyPatchFileButtons';
import { useToolContentCompletion } from '@/hooks/useToolContentCompletion';
import { DiffCount } from '@/components/ui/diff-count';
import type { ToolStateWithMetadata, ToolPartProps, ToolRowHeader } from './types';
import { TOOL_ROW_TITLE_CLASS, TOOL_ROW_DESCRIPTION_CLASS, TOOL_ERROR_ICON_STYLE, TOOL_NORMAL_ICON_STYLE, TOOL_ERROR_TITLE_STYLE, TOOL_NORMAL_TITLE_STYLE } from './toolRowStyles';
import { LiveDuration } from './LiveDuration';
import { useDeferredExpandedContent } from '@/hooks/useDeferredExpandedContent';
import { parseDiffStats, parseWriteLineCount } from './toolChangeSummary';
import { toolChangeMetadata } from '../../../lib/toolChanges';
import { getToolDescriptionPath, toolDisplayName, getToolDescription, describeOpenChamberRow, describeOpencodeRow, toolStatusDetail } from './toolDescriptions';
import { SHELL_TOKEN_CLASS, tokenizeShellCommand } from './shellCommandPreview';
import { ShellCallLabel } from './ShellCallLabel';
import { SHELL_DESCRIBED_NAME_CLASS } from './shellCallLabelClasses';
import { OpenSubtaskButton } from './OpenSubtaskButton';
import { renderAnimatedPathWithIcon } from './toolPathRendering';
import { ToolRowBody } from './ToolRowBody';
import { useToolRowTiming } from './useToolRowTiming';
import { useToolRowOpenActions } from './useToolRowOpenActions';

const optionalDescription = z.string().optional();
const TOOL_SHELL_TITLE_STYLE: React.CSSProperties = { color: 'var(--tools-title)' };

const renderShellCommandTokens = (command: string): React.ReactNode => (
    tokenizeShellCommand(command).map((token, index) => (
        token.kind === 'plain'
            ? token.text
            : <span key={index} className={SHELL_TOKEN_CLASS[token.kind]}>{token.text}</span>
    ))
);

export const ToolPartContent: React.FC<ToolPartProps & { header?: ToolRowHeader; subagentSessionId?: string }> = ({
    part,
    isExpanded: pinned,
    scriptSource,
    onToggle: toggleRow,
    isMobile,
    onShowPopup,
    animateTailText = true,
    failureReason,
    header,
    subagentSessionId: taskSessionId,
}) => {
    const { t } = useI18n();
    const rowRef = React.useRef<HTMLDivElement>(null);
    const [closedId, setClosedId] = React.useState<string>();
    const liveGroup = isExecuteTool(part.tool) && part.state.status === 'running'
        && Array.isArray(part.state.metadata?.toolCalls) && part.state.metadata.toolCalls.length > 1;
    const isExpanded = pinned || (liveGroup && closedId !== part.id);
    const onToggle = (toolId: string) => {
        if (liveGroup) setClosedId(toolId);
        if (isExpanded && !pinned) return;
        if (!isExpanded) dispatchRowExpand(rowRef.current);
        toggleRow(toolId);
    };
    const state = part.state;
    const stateWithData: ToolStateWithMetadata = state;
    const metadata = stateWithData.metadata;
    const input = stateWithData.input;
    const showToolFileIcons = useUIStore((s) => s.showToolFileIcons);
    const currentDirectory = useEffectiveDirectory() ?? '';
    const storeDirectory = useChatTranscriptDirectory();
    const agents = useConfigStore((store) => selectConfigAgentsForDirectory(store, storeDirectory));

    const normalizedPartTool = normalizeToolName(part.tool);
    const isTaskTool = isSubagentTool(normalizedPartTool);
    const presentation = useGuestToolPresentation(part.tool);

    const status: string = state.status;
    const isFinalized = status === 'completed' || status === 'error' || status === 'aborted' || status === 'failed' || status === 'timeout' || status === 'cancelled';
    const isError = status === 'error' || status === 'failed';

    const { isActive, effectiveTimeStart, effectiveTimeEnd } = useToolRowTiming(part.id, stateWithData.time, isFinalized);

    const [headerActionsSlot, setHeaderActionsSlot] = React.useState<HTMLSpanElement | null>(null);

    const shouldTreatAsFinalized = isFinalized;

    const changes = toolChangeMetadata(part);
    const diffStats = React.useMemo(() => {
        return (isExecuteTool(normalizedPartTool) || isEditTool(normalizedPartTool) || isPatchTool(normalizedPartTool))
            ? parseDiffStats(changes)
            : null;
    }, [changes, normalizedPartTool]);
    const writeLineCount = React.useMemo(() => {
        return isWriteTool(normalizedPartTool) ? parseWriteLineCount(input) : null;
    }, [input, normalizedPartTool]);
    const isMultiFileApplyPatch = isPatchTool(normalizedPartTool) && Array.isArray(metadata?.files) && metadata.files.length > 1;
    const script = scriptPresentation(part, currentDirectory, t, agents);
    const descriptionPath = script ? null : getToolDescriptionPath(part, state, currentDirectory);
    const stateOutput = stateWithData.output;
    const plainDescription = script?.detail ?? getToolDescription(part, state, currentDirectory, t, agents);
    const builtInDescription = describeOpenChamberRow(part, input, stateOutput, t)
        ?? describeOpencodeRow(part, plainDescription, t)
        ?? plainDescription;
    const guestHeader = React.useMemo(
        () => (presentation ? renderGuestToolHeader(presentation, { input, output: stateOutput, metadata }) : null),
        [input, metadata, presentation, stateOutput],
    );
    const description = guestHeader?.subtitle ?? builtInDescription;
    const rowTool = script?.tool ?? part.tool;
    const displayName = guestHeader?.title ?? script?.title ?? toolDisplayName(rowTool, t);

    const statusDetail = toolStatusDetail(part, t, script?.issue || (isError && !isExpanded ? failureReason : undefined));

    const guestSubtitle = guestHeader?.subtitle ?? null;
    const justificationText = React.useMemo(() => {
        if (guestSubtitle) {
            return null;
        }
        if (isShellTool(normalizedPartTool)) {
            return null;
        }
        if (isPatchTool(normalizedPartTool)) {
            return null;
        }
        if (
            descriptionPath
            && (isPatchTool(normalizedPartTool) || isEditTool(normalizedPartTool) || isWriteTool(normalizedPartTool))
        ) {
            return null;
        }
        const inputDesc = optionalDescription.safeParse(input?.description).data;
        if (inputDesc?.trim()) {
            return inputDesc;
        }
        return null;
    }, [descriptionPath, guestSubtitle, normalizedPartTool, input]);
    const shellTitle = isShellTool(normalizedPartTool) && !guestSubtitle ? shellTitleFromCallInput(input) : undefined;
    const runtime = React.useContext(RuntimeAPIContext);
    const { openApplyPatchFile, handleMainRowClick, handleMainKeyDown, quickOpenTarget, handleQuickOpen } = useToolRowOpenActions({
        part,
        normalizedPartTool,
        input,
        metadata: changes,
        currentDirectory,
        isTaskTool,
        onToggle,
    });

    const iconStyle = isError ? TOOL_ERROR_ICON_STYLE : TOOL_NORMAL_ICON_STYLE;
    const accent = useGuestToolAccents(storeDirectory ?? undefined)?.(part);
    const titleStyle = isError ? TOOL_ERROR_TITLE_STYLE : accent ? { color: accent } : TOOL_NORMAL_TITLE_STYLE;
    const shouldRenderExpandedContent = useDeferredExpandedContent(isExpanded);
    const contentCompletion = useToolContentCompletion(
        part,
        (shouldRenderExpandedContent && !hasNavigationError(part.tool, part.state.status))
            || (presentation !== null && guestToolHeaderReadsOutput(presentation)),
        storeDirectory ?? undefined,
    );
    const showsDuration = script || isShellTool(normalizedPartTool) || isTaskTool || part.tool === 'openchamber_image' || part.tool === 'generate_video';

    if (!shouldTreatAsFinalized && !isActive && !isTaskTool) {
        return null;
    }

    return (
        <div ref={rowRef}>
            {}
            <div
                className={cn(
                    'group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl',
                    isMultiFileApplyPatch ? 'flex-wrap items-start cursor-pointer' : 'items-center cursor-pointer',
                )}
                onClick={isMultiFileApplyPatch ? () => onToggle(part.id) : handleMainRowClick}
                onKeyDown={isMultiFileApplyPatch ? (event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    onToggle(part.id);
                } : handleMainKeyDown}
                role="button"
                aria-expanded={script ? isExpanded : undefined}
                tabIndex={0}
            >
                <div className={cn('flex gap-1.5', isMultiFileApplyPatch ? 'w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5' : 'items-center flex-shrink-0')}>
                    {isMultiFileApplyPatch ? (
                        <>
                            <div className="flex h-5 flex-shrink-0 items-center gap-1.5">
                                <span className="relative h-3.5 w-3.5 flex-shrink-0">
                                    <span className={cn(
                                        'absolute inset-0 flex items-center justify-center transition-opacity',
                                        isExpanded ? 'opacity-0' : 'group-hover/tool:opacity-0',
                                    )} style={iconStyle}>
                                        {getToolIcon(rowTool, presentation)}
                                    </span>
                                    <Icon
                                        name={isExpanded ? 'arrow-down-s' : 'arrow-right-s'}
                                        className={cn(
                                            'absolute inset-0 h-3.5 w-3.5 transition-opacity',
                                            isExpanded ? 'opacity-100' : 'opacity-0 group-hover/tool:opacity-100',
                                        )}
                                    />
                                </span>
                                <MinDurationShineText
                                    active={Boolean(isActive && !isError)}
                                    minDurationMs={300}
                                    className={cn(TOOL_ROW_TITLE_CLASS, 'flex-shrink-0')}
                                    style={titleStyle}
                                >
                                    {displayName}
                                </MinDurationShineText>
                            </div>
                            <ApplyPatchFileButtons
                                currentDirectory={currentDirectory}
                                metadata={metadata}
                                animate={animateTailText}
                                showFileIcons={showToolFileIcons}
                                textClassName={TOOL_ROW_DESCRIPTION_CLASS}
                                openDiffLabel={t('chat.toolPart.openFileDiff')}
                                onFileClick={runtime?.editor ? openApplyPatchFile : undefined}
                            />
                        </>
                    ) : (
                        <>
                            <div
                                className="relative h-5 w-3.5 flex-shrink-0 cursor-pointer"
                                onClick={(event) => { event.stopPropagation(); onToggle(part.id); }}
                            >
                                <div
                                    className={cn(
                                        'absolute inset-0 flex items-center justify-center transition-opacity',
                                        isExpanded && 'opacity-0',
                                        !isExpanded && 'group-hover/tool:opacity-0'
                                    )}
                                    style={iconStyle}
                                >
                                    {getToolIcon(rowTool, presentation)}
                                </div>
                                <div
                                    className={cn(
                                        'absolute inset-0 transition-opacity flex items-center justify-center',
                                        isExpanded && 'opacity-100',
                                        !isExpanded && 'opacity-0 group-hover/tool:opacity-100'
                                    )}
                                >
                                    {isExpanded ? <Icon name="arrow-down-s" className="h-3.5 w-3.5" /> : <Icon name="arrow-right-s" className="h-3.5 w-3.5" />}
                                </div>
                            </div>
                            <div className={cn('flex items-center min-w-0 flex-1', quickOpenTarget || taskSessionId ? 'gap-1' : 'gap-2')}>
                                <MinDurationShineText
                                    active={Boolean(isActive && !isError)}
                                    minDurationMs={300}
                                    className={cn(TOOL_ROW_TITLE_CLASS, 'flex-shrink-0', shellTitle && SHELL_DESCRIBED_NAME_CLASS)}
                                    style={titleStyle}
                                    title={displayName}
                                >
                                    {displayName}
                                </MinDurationShineText>
                                {quickOpenTarget ? (
                                    <HoverTooltip label={t('chat.toolPart.openFile')}>
                                        <button
                                            type="button"
                                            onClick={handleQuickOpen}
                                            className={cn(
                                                'oc-row-icon-button flex-shrink-0 inline-flex h-4 w-4 items-center justify-center rounded transition-opacity',
                                                'opacity-60 hover:opacity-100 focus-visible:opacity-100',
                                            )}
                                            style={{ color: 'var(--tools-icon)' }}
                                            aria-label={t('chat.toolPart.openFile')}
                                        >
                                            <Icon name="external-link" className="h-3 w-3" />
                                        </button>
                                    </HoverTooltip>
                                ) : null}
                                {taskSessionId ? (
                                    <OpenSubtaskButton sessionId={taskSessionId} agent={subagentAgent(input)} isMobile={isMobile} />
                                ) : null}
                            </div>
                            {showsDuration && effectiveTimeStart !== undefined && !header?.durationUnknown ? (
                                <span className={cn('flex-shrink-0 tabular-nums text-muted-foreground', TOOL_ROW_DESCRIPTION_CLASS)}>
                                    <LiveDuration
                                        start={effectiveTimeStart}
                                        end={effectiveTimeEnd}
                                        active={isActive && effectiveTimeEnd === undefined}
                                    />
                                </span>
                            ) : null}
                            {header?.label ? (
                                <span className={cn('flex-shrink-0 text-muted-foreground', TOOL_ROW_DESCRIPTION_CLASS)}>
                                    {header.label === 'stopped'
                                        ? t('chat.toolPart.background.stoppedLabel')
                                        : t('chat.toolPart.background.label')}
                                </span>
                            ) : null}
                        </>
                    )}
                </div>

                {!isMultiFileApplyPatch && (
                    <div className={cn('flex items-center gap-1 flex-1 min-w-0', TOOL_ROW_DESCRIPTION_CLASS)} style={{ color: 'var(--tools-description)' }}>
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                            {justificationText && (
                                <span
                                    className={cn('min-w-0 truncate', TOOL_ROW_DESCRIPTION_CLASS)}
                                    style={{ color: 'var(--tools-description)' }}
                                    title={justificationText}
                                >
                                    {justificationText}
                                </span>
                            )}
                            {!justificationText && description && (
                                descriptionPath && description === descriptionPath ? (
                                    renderAnimatedPathWithIcon(descriptionPath, animateTailText, false, showToolFileIcons)
                                ) : shellTitle ? (
                                    <ShellCallLabel
                                        title={shellTitle}
                                        command={description}
                                        tooltip
                                        open={isExpanded}
                                        animate={animateTailText}
                                        className={TOOL_ROW_DESCRIPTION_CLASS}
                                        titleStyle={TOOL_SHELL_TITLE_STYLE}
                                    >
                                        {renderShellCommandTokens(description)}
                                    </ShellCallLabel>
                                ) : (
                                    <Text
                                        variant={animateTailText ? 'generate-effect' : 'static'}
                                        className={cn('min-w-0 truncate', TOOL_ROW_DESCRIPTION_CLASS)}
                                        style={{ color: 'var(--tools-title)' }}
                                        title={description}
                                    >
                                        {isShellTool(normalizedPartTool) && !guestSubtitle
                                            ? renderShellCommandTokens(description)
                                            : description}
                                    </Text>
                                )
                            )}
                            {script?.running && !script.single ? <span className="shrink-0 text-[var(--status-info)]">{t('gitView.operation.state.running')} ×{script.running}</span> : null}
                            {statusDetail ? (
                                <>
                                    {justificationText || description ? (
                                        <span aria-hidden="true" className="flex-shrink-0 text-muted-foreground/60">·</span>
                                    ) : null}
                                    <span
                                        className={cn('max-w-[50%] flex-shrink-0 truncate', statusDetail.className, TOOL_ROW_DESCRIPTION_CLASS)}
                                        title={statusDetail.text}
                                    >
                                        {statusDetail.text}
                                    </span>
                                </>
                            ) : null}
                            {diffStats && (
                                <DiffCount added={diffStats.added} removed={diffStats.removed} className="typography-meta" />
                            )}
                            {writeLineCount && (
                                <DiffCount added={writeLineCount} removed={0} hideZero className="typography-meta" />
                            )}
                        </div>
                        {header?.stop ? (
                            <HoverTooltip label={header.stop.ariaLabel}>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={(event) => { event.stopPropagation(); header.stop?.onStop(); }}
                                    className="-my-0.5 flex-shrink-0 text-[var(--status-error)] hover:text-[var(--status-error)]"
                                    aria-label={header.stop.ariaLabel}
                                >
                                    <Icon name="stop" className="size-3" />
                                    {t('chat.toolPart.background.stopLabel')}
                                </Button>
                            </HoverTooltip>
                        ) : null}
                        <span
                            ref={setHeaderActionsSlot}
                            className="-my-0.5 flex flex-shrink-0 items-center gap-1 opacity-0 transition-opacity empty:hidden group-hover/tool:opacity-100 group-focus-within/tool:opacity-100 [@media(hover:none)]:opacity-100"
                        />
                    </div>
                )}
            </div>

            {script ? <Reveal open={isExpanded}>
                <ToolRowBody part={part} state={state} currentDirectory={currentDirectory}
                    isExpanded={isExpanded} onShowPopup={onShowPopup} presentation={presentation}
                    headerActionsSlot={headerActionsSlot} completion={contentCompletion}
                    onInspect={() => { if (!pinned && liveGroup) toggleRow(part.id); }}
                    onToggle={() => onToggle(part.id)} />
            </Reveal> : <div
                aria-hidden={!isExpanded}
                style={{
                    height: isExpanded ? 'auto' : '0px',
                    overflow: isExpanded ? 'visible' : 'hidden',
                    overflowAnchor: 'none',
                }}
            >
                {shouldRenderExpandedContent ? (
                    <ToolRowBody
                        scriptSource={scriptSource}
                        part={part}
                        state={state}
                        currentDirectory={currentDirectory}
                        isExpanded={isExpanded}
                        onShowPopup={onShowPopup}
                        presentation={presentation}
                        headerActionsSlot={headerActionsSlot}
                        completion={contentCompletion}
                        onToggle={() => onToggle(part.id)}
                    />
                ) : null}
            </div>}
        </div>
    );
};
