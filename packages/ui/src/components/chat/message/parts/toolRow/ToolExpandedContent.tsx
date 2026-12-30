import React from 'react';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { SimpleMarkdownRenderer } from '../../../MarkdownRenderer';
import { FormMarkdown } from '../../../FormMarkdown';
import { MessageFilesDisplay } from '../../../FileAttachment';
import type { ToolPart as ToolPartType, ToolState as ToolStateUnion } from '@/lib/opencode/model';
import { HighlightedCode } from '@/components/code/HighlightedCode';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/button';
import type { ToolPopupContent } from '../../types';
import { PlainDiffFallback } from '../PlainDiffFallback';
import { formatInputForDisplay, coerceToText, tryParseJsonOutput } from '../../toolRenderers';
import { Icon } from '@/components/icon/Icon';
import { DiffViewToggle, type DiffViewMode } from '../../DiffViewToggle';
import { useDefaultDiffViewMode } from '../../useDefaultDiffViewMode';
import { resolveGuestToolCard, resolveGuestToolInputCode, type GuestToolRule } from '@/lib/guests/tool-presentation';
import { prepareTaskToolOutput } from '../taskToolModel';
import { fenceUiBlocks } from '../../../uiBlocks/taggedBlocks';
import { useProgramCheck } from '../../../uiBlocks/useUiBlockComponent';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { extractFirstChangedLineFromDiff, getDiffPatchEntries, getToolFallbackDiff, type DiffPatchEntry } from '../toolDiffUtils';
import { getToolDiffPreviewText, isToolDiffPreviewOversized } from '../toolDiffPreview';
import { useStreamingTextThrottle } from '../../../hooks/useStreamingTextThrottle';
import { getToolOutput } from '../toolOutput';
import { toAbsoluteFilePath } from '@/lib/path-utils';
import { executeOutputTruncation, soleNamedCall, isEditTool, isExecuteTool, isFileChangeTool, isPatchTool, isQuestionTool, isShellTool, isSubagentTool, isTodoWriteTool, isWebSearchTool, todoWriteItems, isWriteTool, isOpenChamberTool, openChamberCallSummary } from '@/lib/opencode/tools';
import { ScriptBody } from './ScriptBody';
import { toolContentShellChars } from '@/lib/opencode/toolContentShells';
import { askedQuestions } from '@/lib/opencode/questionInput';
import { readBackgroundSubagentChildID } from '@/lib/opencode/subagent-run';
import { parseWebSearchOutput, webSearchProviderOf } from '@/lib/opencode/websearch';
import { OpenChamberToolOutput } from '../OpenChamberToolOutput';
import { LeadToolOutput } from '../LeadToolOutput';
import { OpencodeToolOutput } from '../OpencodeToolOutput';
import { opencodeCallSucceeded, opencodeToolVerb, parseOpencodeToolResult } from '../opencodeToolResult';
import { hasOpenChamberView, isLeadToolAction, parseOpenChamberEnvelope, secretRowView } from '../openChamberToolEnvelope';
import { Field, QuietAction } from '../ToolResultParts';
import { WebSearchResults } from '../WebSearchResults';
import { TodoWriteList } from '../TodoWriteList';
import { createPortal } from 'react-dom';
import type { ToolStateWithMetadata } from './types';
import { TOOL_COLLAPSED_CUSTOM_STYLE, CODE_TAG_PROPS } from './toolRowStyles';
import { getRelativePath } from './toolPaths';
import { buildWritePreviewPatch } from './toolChangeSummary';
import { hasPatchHeader, toolChangeMetadata, toolEditorPatch } from '../../../lib/toolChanges';
import { CopyToolOutputButton } from './CopyToolOutputButton';
import { getToolDiagnosticSection } from './toolDiagnostics';
import { questionAnswersForCall } from './questionOutput';
import { ToolScrollableSection } from './ToolScrollableSection';
import { CommandOutput } from './CommandOutput';
import { ToolScrollableTextOutput } from './ToolScrollableTextOutput';
import { getToolOutputText } from './toolOutputText';
import { GuestToolCard } from '../GuestToolCard';
import { ToolExtensionFrame } from '../ToolExtensionFrame';
import { buildToolFrameCall, type ToolFrameCallResult } from '../toolExtensionFrameModel';
import { renderPathLikeGitChanges } from './toolPathRendering';
import { DiffPreview } from './DiffPreview';

const useFrameFailureLatch = (isExpanded: boolean, partId: string) => {
    const scopeKey = `${partId}:${isExpanded ? '1' : '0'}`;
    const [failure, setFailure] = React.useState({ key: scopeKey, failed: false });
    if (failure.key !== scopeKey) {
        setFailure({ key: scopeKey, failed: false });
    }
    const frameFailed = isExpanded && failure.key === scopeKey && failure.failed;
    const markFrameFailed = React.useCallback(() => {
        setFailure({ key: scopeKey, failed: true });
    }, [scopeKey]);
    return { frameFailed, markFrameFailed };
};

const RawAnswerToggle: React.FC<{ label: string; onToggle: () => void }> = ({ label, onToggle }) => (
    <QuietAction icon="code-box" label={label} onClick={onToggle} />
);

interface ToolExpandedContentProps {
    part: ToolPartType;
    state: ToolStateUnion;
    currentDirectory: string;
    isExpanded: boolean;
    onShowPopup?: (content: ToolPopupContent) => void;
    presentation: GuestToolRule | null;
    headerActionsSlot: HTMLElement | null;
    delegateHeaderTooltips?: boolean;
}

const OVERSIZED_PATCH_HUNK = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m;

export const ToolExpandedContent: React.FC<ToolExpandedContentProps> = React.memo(({
    part: source,
    state: sourceState,
    currentDirectory,
    isExpanded,
    onShowPopup,
    presentation,
    headerActionsSlot,
    delegateHeaderTooltips,
}) => {
    const { t } = useI18n();
    const isExecute = isExecuteTool(source.tool);
    const part = React.useMemo(() => {
        const named = isExecute && 'metadata' in sourceState ? soleNamedCall(sourceState.metadata) : undefined;
        return named ? { ...source, tool: named.tool, state: { ...sourceState, input: named.input } } : source;
    }, [isExecute, source, sourceState]);
    const state = part.state;
    const runtime = React.useContext(RuntimeAPIContext);
    const mobileActions = useMobileAppActions();
    const defaultDiffViewMode = useDefaultDiffViewMode();
    const [diffViewMode, setDiffViewMode] = React.useState<DiffViewMode>(defaultDiffViewMode);
    const stateWithData = state as ToolStateWithMetadata;
    const metadata = stateWithData.metadata;
    const input = stateWithData.input;
    const rawOutput = getToolOutput(part.tool, stateWithData.output, metadata?.output, state.status);
    const hasStringOutput = typeof rawOutput === 'string' && rawOutput.length > 0;
    const rawOutputString = typeof rawOutput === 'string' ? rawOutput : '';
    const isStreamingBash = isShellTool(part.tool) && state.status === 'running';
    const throttledOutputString = useStreamingTextThrottle({
        text: rawOutputString,
        isStreaming: isStreamingBash,
        identityKey: part.id,
        allowTextReplacement: isStreamingBash,
    });
    const outputString = isStreamingBash ? throttledOutputString : rawOutputString;
    useProgramCheck(isSubagentTool(part.tool) ? rawOutputString : '');
    const isMobile = useUIStore((store) => store.isMobile);
    const openChamberEnvelope = React.useMemo(
        () => (state.status === 'completed' && openChamberCallSummary(part.tool, input) ? parseOpenChamberEnvelope(rawOutputString) : null),
        [input, part.tool, rawOutputString, state.status],
    );
    const opencodeResult = React.useMemo(() => {
        const verb = opencodeToolVerb(part.tool);
        return verb && opencodeCallSucceeded(part) ? parseOpencodeToolResult(verb.tool, rawOutputString) : null;
    }, [part, rawOutputString]);
    const [showRawToolAnswer, setShowRawToolAnswer] = React.useState(false);
    const { frameFailed, markFrameFailed } = useFrameFailureLatch(isExpanded, part.id);
    const toolFrame = presentation?.output === 'frame' ? presentation.frame ?? null : null;
    const stateError = state.status === 'error' && 'error' in state && state.error != null
        ? coerceToText(state.error)
        : null;
    const frameCall = React.useMemo<ToolFrameCallResult | null>(() => {
        if (!toolFrame) return null;
        return buildToolFrameCall({
            sessionId: part.sessionID,
            messageId: part.messageID,
            partId: part.id,
            callId: part.callID,
            tool: part.tool,
            status: state.status,
            input,
            output: rawOutput,
            metadata,
            error: stateError,
        });
    }, [input, metadata, part.callID, part.id, part.messageID, part.sessionID, part.tool, rawOutput, state.status, stateError, toolFrame]);
    const frameFallbackCard = React.useMemo(() => {
        if (!toolFrame || !presentation?.card || !hasStringOutput) return null;
        const parsed = tryParseJsonOutput(getToolOutputText(rawOutputString, part, metadata));
        return parsed.isJson ? resolveGuestToolCard(presentation, parsed.data) : null;
    }, [hasStringOutput, metadata, part, presentation, rawOutputString, toolFrame]);
    const attachments = stateWithData.attachments;
    const changes = toolChangeMetadata(source);
    const diffEntries = React.useMemo(
        () => getDiffPatchEntries(changes, getToolFallbackDiff(changes), (path) => getRelativePath(path, currentDirectory)),
        [currentDirectory, changes]
    );
    const todoItems = React.useMemo(
        () => (isTodoWriteTool(part.tool) && state.status === 'completed' ? todoWriteItems(input) : null),
        [input, part.tool, state.status],
    );
    const showTodoList = todoItems !== null && todoItems.length > 0;
    const inputCode = resolveGuestToolInputCode(presentation?.inputCode, input);
    const hideToolInputPreview = presentation?.hideInputPreview === true
        || isOpenChamberTool(part.tool)
        || showTodoList
        || (opencodeResult !== null && !showRawToolAnswer)
        || isPatchTool(part.tool)
        || isEditTool(part.tool)
        || isExecuteTool(part.tool);
    const executeTruncation = React.useMemo(
        () => (isExecute ? executeOutputTruncation(metadata) : null),
        [isExecute, metadata],
    );
    const diagnosticSection = React.useMemo(
        () => getToolDiagnosticSection(part.tool, input, metadata, currentDirectory),
        [currentDirectory, input, metadata, part.tool],
    );

    const inputTextContent = React.useMemo(() => {
        if (hideToolInputPreview || !input || typeof input !== 'object' || Object.keys(input).length === 0) {
            return '';
        }

        if ('command' in input && typeof input.command === 'string' && isShellTool(part.tool)) {
            return formatInputForDisplay(input, part.tool);
        }

        if (typeof (input as { content?: unknown }).content === 'string') {
            return (input as { content?: string }).content ?? '';
        }

        return formatInputForDisplay(input, part.tool);
    }, [hideToolInputPreview, input, part.tool]);
    const hasInputText = inputTextContent.trim().length > 0;
    const webSearchOutput = React.useMemo(
        () => (isWebSearchTool(part.tool) && state.status === 'completed' && hasStringOutput ? parseWebSearchOutput(outputString) : null),
        [hasStringOutput, outputString, part.tool, state.status],
    );
    const isWriteLikeTool = isWriteTool(part.tool);
    const writeLikeInputPatch = React.useMemo(() => {
        if (!isWriteLikeTool || !hasInputText) {
            return undefined;
        }
        const filePath = typeof input?.filePath === 'string'
            ? input.filePath
            : typeof input?.file_path === 'string'
                ? input.file_path
                : typeof input?.path === 'string'
                    ? input.path
                    : undefined;
        return buildWritePreviewPatch(filePath, inputTextContent);
    }, [hasInputText, input?.filePath, input?.file_path, input?.path, inputTextContent, isWriteLikeTool]);

    React.useEffect(() => {
        setDiffViewMode(defaultDiffViewMode);
    }, [defaultDiffViewMode, part.id]);

    const renderScrollableBlock = (
        content: React.ReactNode,
        options?: { maxHeightClass?: string; className?: string; disableHorizontal?: boolean; outerClassName?: string; followKey?: string }
    ) => (
        <ToolScrollableSection
            maxHeightClass={options?.maxHeightClass}
            className={options?.className}
            disableHorizontal={options?.disableHorizontal}
            outerClassName={options?.outerClassName}
            followKey={options?.followKey}
        >
            {content}
        </ToolScrollableSection>
    );

    const renderResultContent = (changesOnly = false) => {
        const getEntryAbsolutePath = (entry: DiffPatchEntry) => toAbsoluteFilePath(currentDirectory, entry.filePath ?? entry.title);
        const openEntryFile = (entry: DiffPatchEntry, event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            const line = extractFirstChangedLineFromDiff(entry.patch);
            const absolutePath = getEntryAbsolutePath(entry);
            if (runtime?.editor && runtime.runtime.isVSCode) {
                void runtime.editor.openFile(absolutePath, line);
                return;
            }
            useUIStore.getState().openContextFileAtLine(currentDirectory, absolutePath, line ?? 1, 1);
            mobileActions?.openFiles();
        };
        const openEntryDiff = (entry: DiffPatchEntry, event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            const line = extractFirstChangedLineFromDiff(entry.patch);
            const absolutePath = getEntryAbsolutePath(entry);
            if (runtime?.editor && runtime.runtime.isVSCode) {
                const patch = toolEditorPatch(source, entry.patch);
                void runtime.editor.openDiff('', absolutePath, `${getRelativePath(absolutePath, currentDirectory)} (changes)`, { line, patch });
                return;
            }
            const store = useUIStore.getState();
            const relativePath = getRelativePath(absolutePath, currentDirectory);
            if (store.isMobile) {
                store.navigateToDiff(relativePath);
                return;
            }
            store.openContextDiff(currentDirectory, relativePath);
        };
        const renderDiagnosticsSection = () => {
            if (!diagnosticSection) {
                return null;
            }

            return (
                <div
                    className="tool-output-surface rounded-xl p-2 space-y-2"
                    style={{
                        backgroundColor: 'var(--status-error-background)',
                    }}
                >
                    <div className="typography-meta font-medium" style={{ color: 'var(--status-error)' }}>
                        {t('chat.toolPart.lspErrors')}
                    </div>
                    <div className="space-y-1">
                        <div className="flex items-center gap-1 min-w-0">
                            {renderPathLikeGitChanges(diagnosticSection.displayPath, false)}
                        </div>
                        <div className="space-y-1">
                            {diagnosticSection.diagnostics.map((diagnostic, index) => (
                                <div key={`${diagnosticSection.displayPath}:${diagnostic.line}:${diagnostic.character}:${index}`} className="oc-tile-inset rounded-md px-2 py-1">
                                    <div className="flex items-start gap-2 min-w-0">
                                        <span className="typography-micro shrink-0" style={{ color: 'var(--status-error)' }}>
                                            [{diagnostic.line}:{diagnostic.character}]
                                        </span>
                                        <span className="typography-meta text-foreground whitespace-pre-wrap break-words">
                                            {diagnostic.message}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                        {diagnosticSection.remaining > 0 ? (
                            <div className="typography-micro text-muted-foreground">
                                {t('chat.toolPart.moreErrors', { count: diagnosticSection.remaining })}
                            </div>
                        ) : null}
                    </div>
                </div>
            );
        };

        if (presentation?.output && presentation.output !== 'auto' && presentation.output !== 'frame' && hasStringOutput && outputString.trim()) {
            return renderScrollableBlock(
                <ToolScrollableTextOutput
                    output={coerceToText(outputString)}
                    part={part}
                    metadata={metadata}
                    input={input}
                    presentation={presentation}
                    onShowPopup={onShowPopup}
                />
            );
        }

        if (isQuestionTool(part.tool)) {
            if (state.status === 'completed' && hasStringOutput) {
                const parsedQA = questionAnswersForCall(metadata, input, outputString, t('chat.htmlRender.unanswered'));
                if (parsedQA && parsedQA.length > 0) {
                    return renderScrollableBlock(
                        <div className="space-y-2">
                            {parsedQA.map((qa, index) => (
                                <div key={index} className="space-y-0.5">
                                    <FormMarkdown content={qa.question} size="micro" className="text-muted-foreground" />
                                    <div dir="auto" className="typography-meta text-foreground whitespace-pre-wrap">{qa.answer}</div>
                                </div>
                            ))}
                        </div>,
                        { maxHeightClass: 'max-h-[40vh]' }
                    );
                }
            }

            if (state.status === 'error' && 'error' in state) {
                return (
                    <div>
                        <div className="typography-meta font-medium text-muted-foreground mb-1">{t('chat.toolPart.error')}</div>
                        <div className="typography-meta p-2 rounded-xl" style={{
                            backgroundColor: 'var(--status-error-background)',
                            color: 'var(--status-error)',
                        }}>
                            {coerceToText(state.error)}
                        </div>
                    </div>
                );
            }

            const questions = askedQuestions(input);
            if (questions.length > 0) {
                return renderScrollableBlock(
                    <div className="space-y-2">
                        {questions.map((q, index) => (
                            <div key={index} className="space-y-0.5">
                                {q.header ? (
                                    <div dir="auto" className="typography-micro text-muted-foreground">{q.header}</div>
                                ) : null}
                                <FormMarkdown content={q.question} size="meta" className="text-foreground" />
                                {q.options.length > 0 ? (
                                    <div className="flex flex-col items-start gap-1 mt-0.5">
                                        {q.options.map((opt) => (
                                            <span key={opt.label} dir="auto" className="typography-micro max-w-full px-1.5 py-0.5 rounded oc-tile-inset text-muted-foreground [overflow-wrap:anywhere]">
                                                {opt.label}
                                            </span>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        ))}
                    </div>,
                    { maxHeightClass: 'max-h-[40vh]' }
                );
            }

            return <div className="typography-meta text-muted-foreground">{t('chat.toolPart.awaitingResponse')}</div>;
        }

        if (isSubagentTool(part.tool) && hasStringOutput) {
            return renderScrollableBlock(
                <div className="w-full min-w-0">
                    <SimpleMarkdownRenderer content={fenceUiBlocks(prepareTaskToolOutput(outputString))} singleTilde={false} variant="tool" onShowPopup={onShowPopup} uiBlocks />
                </div>
            );
        }

        if (!diffEntries.length && isEditTool(source.tool) && hasPatchHeader(outputString)) {
            return renderScrollableBlock(
                <div className="relative space-y-3">
                    <div className="absolute inset-e-1 top-1"><CopyToolOutputButton output={outputString} /></div>
                    {isToolDiffPreviewOversized(outputString)
                        ? <PlainDiffFallback diff={outputString} />
                        : <ToolScrollableTextOutput output={outputString} part={source} metadata={metadata} input={input} />}
                    {renderDiagnosticsSection()}
                </div>,
            );
        }

        if ((changesOnly || isFileChangeTool(part.tool)) && (diffEntries.length > 0 || !!diagnosticSection)) {
            const renderEntryActions = (entry: DiffPatchEntry, delegateTooltips = false) => {
                const renderOpenAction = (label: string, icon: 'file-edit' | 'git-pull-request', onClick: React.MouseEventHandler<HTMLButtonElement>) => {
                    const button = (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 shrink-0"
                            onClick={onClick}
                            aria-label={label}
                            data-row-tooltip={delegateTooltips ? label : undefined}
                        >
                            <Icon name={icon} className="size-3.5" />
                        </Button>
                    );
                    return delegateTooltips ? button : <HoverTooltip label={label}>{button}</HoverTooltip>;
                };
                return (
                    <>
                        {entry.renderMode === 'diff' ? (
                            <DiffViewToggle mode={diffViewMode} onModeChange={setDiffViewMode} iconClassName="size-3.5" />
                        ) : null}
                        {renderOpenAction(t('chat.toolPart.openFileAtFirstChange'), 'file-edit', (event) => openEntryFile(entry, event))}
                        {renderOpenAction(t('chat.toolPart.openFileDiff'), 'git-pull-request', (event) => openEntryDiff(entry, event))}
                    </>
                );
            };
            const singleEntry = diffEntries.length === 1 && headerActionsSlot ? diffEntries[0] : null;
            return renderScrollableBlock(
                <div className="space-y-3">
                    {singleEntry && isExpanded && headerActionsSlot ? createPortal(renderEntryActions(singleEntry, delegateHeaderTooltips), headerActionsSlot) : null}
                    {diffEntries.map((entry) => (
                        <div key={entry.id} className="w-full min-w-0">
                            {singleEntry ? null : (
                                <div className="mb-1 flex min-w-0 items-center gap-1 py-1">
                                    <div className="min-w-0 flex-1 typography-meta font-medium text-muted-foreground">
                                        {renderPathLikeGitChanges(entry.title)}
                                    </div>
                                    {renderEntryActions(entry)}
                                </div>
                            )}
                            {entry.renderMode === 'diff' ? (
                                <DiffPreview
                                    diff={entry.patch}
                                    diffViewMode={diffViewMode}
                                />
                            ) : (
                                <PlainDiffFallback diff={entry.patch} />
                            )}
                        </div>
                    ))}
                    {renderDiagnosticsSection()}
                </div>,
                { outerClassName: 'w-[calc(100%+0.375rem)]' },
            );
        }

        if (isWriteLikeTool) {
            return null;
        }

        if (showTodoList && todoItems) {
            return renderScrollableBlock(<TodoWriteList items={todoItems} />, { maxHeightClass: 'max-h-[40vh]', disableHorizontal: true });
        }

        if (webSearchOutput) {
            return renderScrollableBlock(
                <WebSearchResults output={webSearchOutput} providerId={webSearchProviderOf(metadata)} />,
                { maxHeightClass: 'max-h-[50vh]' }
            );
        }

        if (opencodeResult && !showRawToolAnswer) {
            return renderScrollableBlock(
                <div className="space-y-2">
                    <OpencodeToolOutput
                        result={opencodeResult}
                        rawToggle={<RawAnswerToggle label={t('chat.toolPart.openchamber.raw.show')} onToggle={() => setShowRawToolAnswer(true)} />}
                    />
                </div>
            );
        }

        const secret = !showRawToolAnswer ? secretRowView(openChamberEnvelope) : null;
        if (secret) {
            const ran = openChamberEnvelope?.action === 'secret.run';
            return renderScrollableBlock(
                <div className="space-y-2">
                    {secret.output
                        ? <CommandOutput output={secret.output} language="text" />
                        : secret.file
                            ? <Field label={t('chat.toolPart.openchamber.field.file')}>{secret.file}</Field>
                            : ran ? <div className="typography-meta text-muted-foreground">{t('chat.toolPart.noOutputProduced')}</div> : null}
                    <RawAnswerToggle label={t('chat.toolPart.openchamber.raw.show')} onToggle={() => setShowRawToolAnswer(true)} />
                </div>,
                { maxHeightClass: ran ? 'max-h-[46vh]' : 'max-h-60' },
            );
        }

        if (openChamberEnvelope && !showRawToolAnswer) {
            const showRaw = (
                <RawAnswerToggle label={t('chat.toolPart.openchamber.raw.show')} onToggle={() => setShowRawToolAnswer(true)} />
            );
            if (!openChamberEnvelope.ok && openChamberEnvelope.errorMessage) {
                return renderScrollableBlock(
                    <div className="space-y-1.5">
                        <div className="typography-meta whitespace-pre-wrap break-words" style={{ color: 'var(--status-error)' }}>
                            {openChamberEnvelope.errorMessage}
                        </div>
                        {showRaw}
                    </div>
                );
            }
            if (hasOpenChamberView(openChamberEnvelope)) {
                return renderScrollableBlock(
                    <div className="space-y-2">
                        {isLeadToolAction(openChamberEnvelope.action)
                            ? <LeadToolOutput envelope={openChamberEnvelope} input={input} directory={currentDirectory} isMobile={isMobile} rawToggle={showRaw} />
                            : <OpenChamberToolOutput envelope={openChamberEnvelope} part={part} input={input} directory={currentDirectory} isMobile={isMobile} onShowPopup={onShowPopup} rawToggle={showRaw} />}
                    </div>
                );
            }
        }

        if (hasStringOutput && outputString.trim()) {
            const output = (
                <ToolScrollableTextOutput
                    output={coerceToText(outputString)}
                    part={part}
                    metadata={metadata}
                    input={input}
                    isStreaming={isStreamingBash}
                />
            );

            return renderScrollableBlock(
                (openChamberEnvelope || opencodeResult) && showRawToolAnswer ? (
                    <div className="space-y-2">
                        <RawAnswerToggle label={t('chat.toolPart.openchamber.raw.hide')} onToggle={() => setShowRawToolAnswer(false)} />
                        {output}
                    </div>
                ) : output,
                {
                    maxHeightClass: isShellTool(part.tool) ? 'max-h-[46vh]' : undefined,
                    followKey: isStreamingBash ? outputString : undefined,
                }
            );
        }

        return renderScrollableBlock(
            <div className="typography-meta text-muted-foreground">{t('chat.toolPart.noOutputProduced')}</div>,
            { maxHeightClass: 'max-h-60' }
        );
    };

    const hasVisibleOutput = outputString.trim().length > 0;
    const shouldRenderResult = (state.status === 'completed' && 'output' in state && (hasVisibleOutput || !readBackgroundSubagentChildID(part)))
        || (isShellTool(part.tool) && hasVisibleOutput);
    const hasFrameCardFallback = Boolean(presentation && frameFallbackCard);
    const mountToolFrame = Boolean(toolFrame && presentation && frameCall?.kind === 'ready' && !(frameFailed && hasFrameCardFallback));
    const showFrameFallbackCard = Boolean(toolFrame && presentation && !mountToolFrame && frameFallbackCard);
    const frameHandlesOutput = mountToolFrame || showFrameFallbackCard;
    const guestReplacesResult = Boolean(
        presentation?.output
        && presentation.output !== 'auto'
        && (presentation.output === 'frame' ? frameHandlesOutput : hasStringOutput && outputString.trim()),
    );
    const resultDrawsReportedPatch = isFileChangeTool(part.tool)
        && diffEntries.some((entry) => entry.renderMode === 'diff' || (isToolDiffPreviewOversized(entry.patch) && OVERSIZED_PATCH_HUNK.test(getToolDiffPreviewText(entry.patch))));
    const hidesWriteInputPreview = isWriteLikeTool && shouldRenderResult && !guestReplacesResult && resultDrawsReportedPatch;

    const renderToolFrameSlot = (): React.ReactNode => {
        if (mountToolFrame && toolFrame && presentation && frameCall?.kind === 'ready') {
            const fallback = frameFallbackCard
                ? renderScrollableBlock(<GuestToolCard result={frameFallbackCard} guestId={presentation.guestId} tool={part.tool} />)
                : shouldRenderResult
                    ? <div>{renderResultContent()}</div>
                    : null;
            return (
                <ToolExtensionFrame
                    guestId={presentation.guestId}
                    frame={toolFrame}
                    messageId={part.messageID}
                    partId={part.id}
                    callKey={frameCall.callKey}
                    payload={frameCall.call}
                    onLoadError={markFrameFailed}
                    fallback={fallback}
                />
            );
        }
        if (showFrameFallbackCard && presentation && frameFallbackCard) {
            return renderScrollableBlock(<GuestToolCard result={frameFallbackCard} guestId={presentation.guestId} tool={part.tool} />);
        }
        return null;
    };

    if (isExecute) {
        const frameSlot = renderToolFrameSlot();
        return <>
            <ScriptBody part={source} directory={currentDirectory}
                changes={diffEntries.length ? renderResultContent(true) : null}
                result={frameSlot ?? (toolContentShellChars(source) === null && (shouldRenderResult || hasVisibleOutput) ? renderResultContent() : null)} />
            {executeTruncation ? <div className="typography-meta mt-1 break-words text-muted-foreground">
                {t('chat.toolPart.outputTruncated')} <bdi>{executeTruncation.outputPath}</bdi>
            </div> : null}
            {state.status === 'error' ? <div className="typography-meta whitespace-pre-wrap break-words text-[var(--status-error)]">{state.error}</div> : null}
            {attachments?.length ? <MessageFilesDisplay files={attachments} onShowPopup={onShowPopup} compact /> : null}
        </>;
    }

    return (
        <div className="relative space-y-2">
            {inputCode ? renderScrollableBlock(
                <div dir="ltr">
                    <HighlightedCode
                        {...inputCode}
                        style={TOOL_COLLAPSED_CUSTOM_STYLE}
                        codeStyle={CODE_TAG_PROPS.style}
                        preserveLineEndings
                    />
                </div>,
                { maxHeightClass: 'max-h-60', className: 'tool-input-surface' },
            ) : null}
            {isQuestionTool(part.tool) ? (
                renderResultContent()
            ) : (
                <>
                    {hasInputText && !hidesWriteInputPreview ? renderScrollableBlock(
                        isWriteLikeTool && writeLikeInputPatch ? (
                            <DiffPreview
                                diff={writeLikeInputPatch}
                                diffViewMode={diffViewMode}
                            />
                        ) : isSubagentTool(part.tool) ? (
                            <div className="tool-input-text tool-prose-text whitespace-pre-wrap break-words text-muted-foreground">
                                {inputTextContent}
                            </div>
                        ) : (
                            <pre
                                className="tool-input-text whitespace-pre-wrap break-words text-muted-foreground m-0"
                                style={TOOL_COLLAPSED_CUSTOM_STYLE}
                            >
                                {inputTextContent}
                            </pre>
                        ),
                        {
                            maxHeightClass: isWriteLikeTool && writeLikeInputPatch && isExpanded ? 'max-h-[50vh]' : 'max-h-60',
                            className: 'tool-input-surface',
                        }
                    ) : null}

                    {renderToolFrameSlot()}

                    {shouldRenderResult && !frameHandlesOutput && (
                        <div>
                            {renderResultContent()}
                        </div>
                    )}

                    {state.status === 'error' && 'error' in state && (
                        <div>
                            <div className="typography-meta font-medium text-muted-foreground mb-1">{t('chat.toolPart.error')}</div>
                            <div className="typography-meta p-2 rounded-xl" style={{
                                backgroundColor: 'var(--status-error-background)',
                                color: 'var(--status-error)',
                            }}>
                                {coerceToText(state.error)}
                            </div>
                        </div>
                    )}
                </>
            )}

            {Array.isArray(attachments) && attachments.length > 0 && state.status === 'completed' ? (
                <MessageFilesDisplay files={attachments} onShowPopup={onShowPopup} compact />
            ) : null}
        </div>
    );
});

ToolExpandedContent.displayName = 'ToolExpandedContent';
