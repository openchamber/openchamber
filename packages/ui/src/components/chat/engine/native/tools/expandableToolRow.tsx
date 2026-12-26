import React from 'react';
import { z } from 'zod';
import { buttonVariants } from '@/components/ui/button-variants';
import { subscribeDurationTicker } from '@/hooks/useDurationTicker';
import { usePublishToolRowContent } from '@/hooks/usePublishToolRowContent';
import { isFinalToolStatus, type ToolPart } from '@/lib/opencode/model';
import { readBackgroundShellID, readRunningShellID, shellTitleFromCallInput } from '@/lib/opencode/background-shell';
import { toolContentShellChars } from '@/lib/opencode/toolContentShells';
import { guestToolHeaderReadsOutput, renderGuestToolHeader, type GuestToolRule } from '@/lib/guests/tool-presentation';
import {
    isEditTool, isExecuteTool, isPatchTool, isShellTool, isSubagentTool,
    isWriteTool, normalizeToolName, soleDirectCall, subagentAgent,
} from '@/lib/opencode/tools';
import { cn } from '@/lib/utils';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { toolChangeMetadata } from '../../../lib/toolChanges';
import { isToolExpandedInCache, readExpandedToolsCache, writeExpandedToolsCache } from '../../../message/expandedToolsCache';
import { scheduleDeferredToolBodyMount } from '../../../message/parts/toolRow/deferredExpandedContent';
import { formatDuration } from '../../../message/parts/toolRow/formatDuration';
import { scriptPresentation } from '../../../message/parts/toolRow/scriptPresentation';
import { SHELL_DESCRIBED_NAME_CLASS } from '../../../message/parts/toolRow/shellCallLabelClasses';
import { FOLD_DURATION_S, HeightMotion, prefersReducedMotion } from '../../heightMotion';
import { subtaskAgentLabel } from '../../../message/parts/toolRow/useOpenSubtask';
import { parseDiffStats, parseWriteLineCount } from '../../../message/parts/toolRow/toolChangeSummary';
import {
    describeOpencodeRow, describeOpenChamberRow, getToolDescription, getToolDescriptionPath, toolDisplayName, toolStatusDetail,
} from '../../../message/parts/toolRow/toolDescriptions';
import { TOOL_PART_ERROR_CLASS, TOOL_ROW_DESCRIPTION_CLASS, TOOL_ROW_TITLE_CLASS } from '../../../message/parts/toolRow/toolRowStyles';
import type { ToolPartProps, ToolRowContentProps, ToolStateWithMetadata } from '../../../message/parts/toolRow/types';
import { createToolRowOpenActions } from '../../../message/parts/toolRow/useToolRowOpenActions';
import { el, iconElement, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext, NativeView } from '../types';
import {
    busyTitle, DESCRIPTION_COLOR, ERROR_COLOR, fileIcon, ICON_ACTION_CLASS, ICON_COLOR,
    shellCallLabel, shellCommandSpan, syncColor, textSpan, TOOL_COLOR, toolDiffCount, toolIcon, toolPath,
} from './toolDom';
import { patchFiles } from './patchFiles';
import { ExpandedToolIsland, GuestHeaderContentCompletion, ToolBoundary, ToolControllerIsland, type ToolController } from './toolRowIslands';

export type ExpandableToolRowInput = Pick<ToolPartProps, 'part' | 'animateTailText' | 'onShowPopup' | 'failureReason'>;

const descriptionString = z.string().optional();

function toolRowParts(part: ToolPart, resolve: (name: string) => GuestToolRule | null) {
    if (!isExecuteTool(part.tool) || !isFinalToolStatus(part.state.status)) return { header: part };
    const metadata = 'metadata' in part.state ? part.state.metadata : undefined;
    const direct = part.state.status === 'completed' ? soleDirectCall(metadata) : undefined;
    const shown = direct && resolve(direct.tool)
        ? { ...part, tool: direct.tool, state: { ...part.state, input: direct.input } }
        : part;
    return { header: shown };
}

function controllerFor(part: ToolPart): ToolController | undefined {
    const tool = normalizeToolName(part.tool);
    if (isSubagentTool(tool)) return { kind: 'subagent' };
    if (!isShellTool(tool)) return undefined;
    const shellID = readBackgroundShellID(part);
    if (shellID) return { kind: 'background', shellID };
    if (readRunningShellID(part) || (part.state.status === 'error' && part.state.metadata?.interrupted === true)) return { kind: 'shell' };
    return undefined;
}

function rowTiming() {
    let id: string | undefined;
    let firstStart: number | undefined;
    let lastEnd: number | undefined;
    let localStart: number | undefined;
    let localEnd: number | undefined;
    return (partId: string, time: ToolStateWithMetadata['time'], isFinal: boolean) => {
        if (id !== partId) {
            id = partId;
            firstStart = lastEnd = localStart = localEnd = undefined;
        }
        if (time?.start !== undefined) firstStart = Math.min(firstStart ?? time.start, time.start);
        else if (!isFinal) localStart ??= Date.now();
        if (time?.end !== undefined) lastEnd = Math.max(lastEnd ?? time.end, time.end);
        const start = localStart ?? firstStart;
        if (isFinal && start !== undefined && lastEnd === undefined) localEnd ??= Date.now();
        return { start, end: isFinal ? lastEnd ?? localEnd : undefined };
    };
}

function durationLabel() {
    const element = el('span', cn('flex-shrink-0 tabular-nums text-muted-foreground', TOOL_ROW_DESCRIPTION_CLASS));
    const text = document.createTextNode('');
    element.append(text);
    let start: number | undefined;
    let end: number | undefined;
    let unsubscribe: (() => void) | undefined;
    let latest = Date.now();
    const tick = (now: number) => {
        latest = now;
        if (start !== undefined) syncText(text, formatDuration(start, end, now));
    };
    return {
        update(nextStart: number | undefined, nextEnd: number | undefined, active: boolean) {
            const fresh = start === undefined;
            start = nextStart;
            end = nextEnd;
            if (start !== undefined && active && !unsubscribe) unsubscribe = subscribeDurationTicker(tick);
            else if ((start === undefined || !active) && unsubscribe) {
                unsubscribe();
                unsubscribe = undefined;
            }
            if (start === undefined) return null;
            tick(fresh && !active ? Date.now() : latest);
            return element;
        },
        dispose: () => unsubscribe?.(),
    };
}

export function createExpandableToolRow(input: ExpandableToolRowInput, context: NativeContext): NativeView<ExpandableToolRowInput> {
    const element = el('div');
    const headerNode = el('div', undefined, { role: 'button', tabindex: '0' });
    const leading = el('div');
    const iconOuter = el('div', 'relative h-5 w-3.5 flex-shrink-0 cursor-pointer');
    const iconNode = el('div');
    const chevronContainer = el('div');
    iconOuter.append(iconNode, chevronContainer);
    const icon = toolIcon(iconNode);
    const patchHeading = el('div', 'flex h-5 flex-shrink-0 items-center gap-1.5');
    const patchIconOuter = el('span', 'relative h-3.5 w-3.5 flex-shrink-0');
    const patchIconNode = el('span');
    patchIconOuter.append(patchIconNode);
    patchHeading.append(patchIconOuter);
    const patchIcon = toolIcon(patchIconNode);
    const files = patchFiles();
    const titles = el('div');
    const title = el('span');
    const titleText = document.createTextNode('');
    title.append(titleText);
    titles.append(title);
    const busy = busyTitle(title);
    const duration = durationLabel();
    const timing = rowTiming();
    const quick = el('button', ICON_ACTION_CLASS, { type: 'button' });
    quick.append(iconElement('external-link', 'h-3 w-3'));
    syncColor(quick, ICON_COLOR);
    const subtask = el('button', ICON_ACTION_CLASS, { type: 'button' });
    subtask.append(iconElement('external-link', 'h-3 w-3'));
    syncColor(subtask, ICON_COLOR);
    const label = textSpan();
    const descriptionOuter = el('div', cn('flex items-center gap-1 flex-1 min-w-0', TOOL_ROW_DESCRIPTION_CLASS));
    syncColor(descriptionOuter, DESCRIPTION_COLOR);
    const descriptionInner = el('div', 'flex items-center gap-1 flex-1 min-w-0');
    const description = textSpan();
    const shellDescription = shellCommandSpan();
    const shellLabel = shellCallLabel();
    const pathContainer = el('span', 'min-w-0 inline-flex items-center gap-1 overflow-hidden');
    const pathIcon = fileIcon('h-3.5 w-3.5 flex-shrink-0');
    const pathLabel = toolPath({
        className: cn('min-w-0 inline-flex max-w-full items-baseline overflow-hidden', TOOL_ROW_DESCRIPTION_CLASS),
        singleClassName: cn('min-w-0 truncate whitespace-nowrap', TOOL_ROW_DESCRIPTION_CLASS),
        nested: true,
    });
    const failureSeparator = el('span', 'flex-shrink-0 text-muted-foreground/60', { 'aria-hidden': 'true' });
    failureSeparator.textContent = '·';
    const failure = textSpan();
    const progress = textSpan();
    const diff = toolDiffCount();
    const writeDiff = toolDiffCount();
    const stopButton = el('button', cn(buttonVariants({
        variant: 'ghost',
        size: 'xs',
        className: '-my-0.5 flex-shrink-0 text-[var(--status-error)] hover:text-[var(--status-error)]',
    })), { type: 'button', 'data-slot': 'button', 'data-size': 'xs' });
    const stopText = document.createTextNode('');
    stopButton.append(iconElement('stop', 'size-3'), stopText);
    const actionsSlot = el('span', '-my-0.5 flex flex-shrink-0 items-center gap-1 opacity-0 transition-opacity empty:hidden group-hover/tool:opacity-100 group-focus-within/tool:opacity-100 [@media(hover:none)]:opacity-100');
    descriptionOuter.append(descriptionInner, actionsSlot);
    const body = el('div');
    headerNode.append(leading);
    element.append(headerNode, body);

    let current = input;
    let nextContext = context;
    let expanded = isToolExpandedInCache(input.part.messageID, input.part.id);
    let manual = expanded;
    let motion: HeightMotion | undefined;
    let bodyReady = expanded;
    let cancelMount: (() => void) | undefined;
    let bodyIsland: IslandHandle | undefined;
    let controllerIsland: IslandHandle | undefined;
    let controllerKey: string | undefined;
    const failures = new Set<'controller' | 'body'>();
    let guestCompletion: IslandHandle | undefined;
    let subtaskSession: string | undefined;
    let agentLabel = '';
    let previousChevron: string | undefined;
    let rowProps: ToolRowContentProps | undefined;
    let displayParts: ReturnType<typeof toolRowParts> | undefined;
    let snapshotPart: ToolPart | undefined;
    let presentationResolver: ((name: string) => GuestToolRule | null) | undefined;
    let multi = false;
    let action: ReturnType<typeof createToolRowOpenActions> | undefined;
    let stop: (() => void) | undefined;
    let disposed = false;

    const commitIslands = () => nextContext.islands.requestCommit?.();
    const onFailureChange = (island: 'controller' | 'body', failed: boolean) => {
        if (failed === failures.has(island)) return;
        if (failed) failures.add(island);
        else failures.delete(island);
        if (failures.size > 0) {
            syncClass(element, TOOL_PART_ERROR_CLASS);
            headerNode.remove();
            body.remove();
        } else {
            syncAttribute(element, 'class', undefined);
            element.prepend(headerNode, body);
        }
    };
    const controllerFallback = { host: element, onFailureChange: (failed: boolean) => onFailureChange('controller', failed) };
    const bodyFallback = { host: element, onFailureChange: (failed: boolean) => onFailureChange('body', failed) };
    const pinOpen = () => {
        if (manual) return;
        manual = true;
        const { messageID, id } = current.part;
        writeExpandedToolsCache(messageID, readExpandedToolsCache(messageID).add(id));
    };
    const moveScript = () => {
        if (!isExecuteTool(current.part.tool) || !body.isConnected || prefersReducedMotion()) return;
        if (motion) {
            if (expanded) motion.show();
            else motion.hide();
            return;
        }
        motion = new HeightMotion({
            element: body, from: expanded ? 0 : null, open: expanded, durationS: FOLD_DURATION_S, fold: true,
            natural: () => body.firstElementChild?.getBoundingClientRect().height ?? 0,
            viewport: () => null,
            onRest: (open) => {
                motion = undefined;
                if (!open && !disposed) {
                    bodyReady = false;
                    refresh();
                    commitIslands();
                }
            },
        });
    };
    const onToggle = () => {
        manual = true;
        if (!expanded) dispatchRowExpand(element);
        expanded = !expanded;
        moveScript();
        const { messageID, id } = current.part;
        const stored = readExpandedToolsCache(messageID);
        if (expanded) stored.add(id);
        else stored.delete(id);
        writeExpandedToolsCache(messageID, stored);
        cancelMount?.();
        cancelMount = undefined;
        bodyReady = !!motion && bodyReady;
        if (expanded) {
            cancelMount = scheduleDeferredToolBodyMount(() => {
                cancelMount = undefined;
                bodyReady = true;
                refresh();
                commitIslands();
            });
        }
        refresh();
        commitIslands();
    };

    headerNode.onclick = (event) => {
        if (multi) onToggle();
        else action?.handleMainRowClick(headerNode, event);
    };
    headerNode.onkeydown = (event) => {
        if (!multi) {
            action?.handleMainKeyDown(event);
        } else if (event.target === headerNode && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            onToggle();
        }
    };
    iconOuter.onclick = (event) => { event.stopPropagation(); onToggle(); };
    quick.onclick = (event) => action?.handleQuickOpen(event);
    subtask.onpointerdown = (event) => event.stopPropagation();
    subtask.onclick = (event) => {
        event.stopPropagation();
        if (subtaskSession) nextContext.toolRows?.openSubtask?.(subtaskSession, agentLabel, nextContext.device.isMobile);
    };
    stopButton.onclick = (event) => { event.stopPropagation(); stop?.(); };

    const readPresentation = (name: string) => nextContext.toolRows?.resolvePresentation(name) ?? null;

    const render = ({ part, header, subagentSessionId }: ToolRowContentProps) => {
        const directory = nextContext.directory ?? '';
        const { t } = nextContext.i18n;
        const animate = current.animateTailText ?? true;
        const state: ToolStateWithMetadata = part.state;
        const { metadata, input: toolInput } = state;
        const tool = normalizeToolName(part.tool);
        const isTaskTool = isSubagentTool(tool);
        const presentation = readPresentation(part.tool);
        const status: string = state.status;
        const isFinal = status === 'completed' || status === 'error' || status === 'aborted' || status === 'failed' || status === 'timeout' || status === 'cancelled';
        const isError = status === 'error' || status === 'failed';
        const isActive = !isFinal;
        const { start, end } = timing(part.id, state.time, isFinal);
        multi = isPatchTool(tool) && Array.isArray(metadata?.files) && metadata.files.length > 1;
        const script = scriptPresentation(part, directory, t, nextContext.agents);
        const rowTool = script?.tool ?? part.tool;
        const descriptionPath = script ? null : getToolDescriptionPath(part, state, directory);
        const plainDescription = script?.detail ?? getToolDescription(part, state, directory, t, nextContext.agents);
        const output = state.output;
        const guest = presentation ? renderGuestToolHeader(presentation, { input: toolInput, output, metadata }) : null;
        const detail = guest?.subtitle ?? describeOpenChamberRow(part, toolInput, output, t)
            ?? describeOpencodeRow(part, plainDescription, t) ?? plainDescription;
        const displayName = guest?.title ?? script?.title ?? toolDisplayName(rowTool, t);
        const inputDescription = descriptionString.safeParse(toolInput?.description).data;
        const justification = !guest?.subtitle && !isShellTool(tool) && !isPatchTool(tool)
            && !(descriptionPath && (isEditTool(tool) || isWriteTool(tool)))
            && inputDescription?.trim() ? inputDescription : undefined;
        const shellTitle = isShellTool(tool) && !guest?.subtitle ? shellTitleFromCallInput(toolInput) : undefined;
        const statusDetail = toolStatusDetail(part, t, script?.issue || (isError && !expanded ? current.failureReason : undefined));
        const changes = toolChangeMetadata(part);
        action = createToolRowOpenActions({
            part, normalizedPartTool: tool, input: toolInput, metadata: changes, currentDirectory: directory, isTaskTool, onToggle,
        }, nextContext.toolRows?.runtime ?? null, nextContext.toolRows?.mobileActions ?? null);
        stop = header?.stop?.onStop;

        syncClass(headerNode, cn('group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl',
            multi ? 'flex-wrap items-start cursor-pointer' : 'items-center cursor-pointer'));
        syncClass(leading, cn('flex gap-1.5', multi ? 'w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5' : 'items-center flex-shrink-0'));
        const iconOpacity = expanded ? 'opacity-0' : 'group-hover/tool:opacity-0';
        const chevronOpacity = expanded ? 'opacity-100' : 'opacity-0 group-hover/tool:opacity-100';
        const chevron = expanded ? 'arrow-down-s' : 'arrow-right-s';
        if (chevron !== previousChevron) {
            previousChevron = chevron;
            const normalChevron = iconElement(chevron, 'h-3.5 w-3.5');
            const patchChevron = iconElement(chevron, `absolute inset-0 h-3.5 w-3.5 transition-opacity ${chevronOpacity}`);
            chevronContainer.replaceChildren(normalChevron);
            syncChildren(patchIconOuter, [patchIconNode, patchChevron]);
        }
        const chosenIcon = multi ? patchIconNode : iconNode;
        syncClass(chosenIcon, `absolute inset-0 flex items-center justify-center transition-opacity ${iconOpacity}`);
        syncColor(chosenIcon, isError ? ERROR_COLOR : ICON_COLOR);
        (multi ? patchIcon : icon).update(rowTool, presentation, nextContext.islands);
        syncClass(chevronContainer, `absolute inset-0 transition-opacity flex items-center justify-center ${chevronOpacity}`);
        busy.update(isActive && !isError, cn(TOOL_ROW_TITLE_CLASS, 'flex-shrink-0', shellTitle && SHELL_DESCRIBED_NAME_CLASS), 300,
            nextContext.toolRows?.clockPaused || nextContext.toolRows?.callsAwaitingPermission?.has(part.callID));
        syncColor(title, isError ? ERROR_COLOR : nextContext.toolRows?.resolveAccent?.(part) ?? DESCRIPTION_COLOR);
        syncAttribute(title, 'title', multi ? undefined : displayName);
        syncText(titleText, displayName);

        subtaskSession = multi ? undefined : subagentSessionId;
        if (multi) {
            duration.update(undefined, undefined, false);
            if (title.parentElement !== patchHeading) patchHeading.append(title);
            syncChildren(leading, [patchHeading, ...files.update(metadata, nextContext, animate, action.openApplyPatchFile)]);
            descriptionOuter.remove();
        } else {
            files.dispose();
            if (title.parentElement !== titles) titles.prepend(title);
            const canQuickOpen = Boolean(action.quickOpenTarget);
            const quickLabel = canQuickOpen ? t('chat.toolPart.openFile') : undefined;
            syncAttribute(quick, 'aria-label', quickLabel);
            syncAttribute(quick, 'data-row-tooltip', quickLabel);
            if (canQuickOpen && quick.parentElement !== titles) titles.append(quick);
            else if (!canQuickOpen) quick.remove();
            syncClass(titles, cn('flex items-center min-w-0 flex-1', canQuickOpen || subagentSessionId ? 'gap-1' : 'gap-2'));
            agentLabel = subtaskAgentLabel(nextContext.agents, subagentAgent(toolInput), t);
            const subtaskLabel = subtaskSession ? t('chat.toolPart.openSubtask', { type: agentLabel }) : undefined;
            syncAttribute(subtask, 'aria-label', subtaskLabel);
            syncAttribute(subtask, 'data-row-tooltip', subtaskLabel);
            if (subtaskSession && subtask.parentElement !== titles) titles.append(subtask);
            else if (!subtaskSession) subtask.remove();
            const showDuration = (script || isShellTool(tool) || isTaskTool || part.tool === 'openchamber_image' || part.tool === 'generate_video') && !header?.durationUnknown;
            const durationNode = duration.update(showDuration ? start : undefined, end, isActive && !nextContext.toolRows?.clockPaused);
            const labelText = header?.label === 'stopped' ? t('chat.toolPart.background.stoppedLabel') : t('chat.toolPart.background.label');
            if (header?.label) label.sync(labelText, cn('flex-shrink-0 text-muted-foreground', TOOL_ROW_DESCRIPTION_CLASS));
            syncChildren(leading, [iconOuter, titles, ...(durationNode ? [durationNode] : []), ...(header?.label ? [label.node] : [])]);

            const descriptions: Node[] = [];
            if (justification) {
                description.sync(justification, cn('min-w-0 truncate', TOOL_ROW_DESCRIPTION_CLASS), DESCRIPTION_COLOR, justification);
                descriptions.push(description.node);
            } else if (detail) {
                if (descriptionPath && detail === descriptionPath) {
                    const showIcon = nextContext.settings?.showToolFileIcons ?? true;
                    if (showIcon) pathIcon.update(descriptionPath, nextContext.toolRows?.themeVariant ?? 'dark');
                    syncAttribute(pathContainer, 'title', descriptionPath);
                    syncChildren(pathContainer, [...(showIcon ? [pathIcon.node] : []), pathLabel(descriptionPath, animate)]);
                    descriptions.push(pathContainer);
                } else if (shellTitle) {
                    shellLabel.sync(shellTitle, detail, expanded, TOOL_ROW_DESCRIPTION_CLASS, animate);
                    descriptions.push(shellLabel.node);
                } else if (isShellTool(tool) && !guest?.subtitle) {
                    shellDescription.sync(detail, cn('min-w-0 truncate', TOOL_ROW_DESCRIPTION_CLASS), TOOL_COLOR, detail, animate);
                    descriptions.push(shellDescription.node);
                } else {
                    description.sync(detail, cn('min-w-0 truncate', TOOL_ROW_DESCRIPTION_CLASS), TOOL_COLOR, detail, animate);
                    descriptions.push(description.node);
                }
            }
            if (script?.running && !script.single) {
                progress.sync(`${t('gitView.operation.state.running')} ×${script.running}`, 'shrink-0 text-[var(--status-info)]');
                descriptions.push(progress.node);
            }
            if (statusDetail) {
                if (justification || detail) descriptions.push(failureSeparator);
                failure.sync(statusDetail.text, cn('max-w-[50%] flex-shrink-0 truncate', statusDetail.className, TOOL_ROW_DESCRIPTION_CLASS), undefined, statusDetail.text);
                descriptions.push(failure.node);
            }
            const stats = script || isEditTool(tool) || isPatchTool(tool) ? parseDiffStats(changes) : null;
            const write = isWriteTool(tool) ? parseWriteLineCount(toolInput) : null;
            if (stats) {
                const counts = diff(stats.added, stats.removed);
                if (counts) descriptions.push(counts);
            }
            if (write) {
                const counts = writeDiff(write, 0, true);
                if (counts) descriptions.push(counts);
            }
            syncChildren(descriptionInner, descriptions);
            const stopLabel = header?.stop?.ariaLabel;
            syncAttribute(stopButton, 'aria-label', stopLabel);
            syncAttribute(stopButton, 'data-row-tooltip', stopLabel);
            if (stopLabel) syncText(stopText, t('chat.toolPart.background.stopLabel'));
            syncChildren(descriptionOuter, [descriptionInner, ...(stopLabel ? [stopButton] : []), actionsSlot]);
            if (descriptionOuter.parentElement !== headerNode) headerNode.append(descriptionOuter);
        }

        syncAttribute(headerNode, 'aria-expanded', script ? String(expanded) : undefined);
        syncAttribute(body, 'aria-hidden', String(!expanded));
        body.inert = isExecuteTool(current.part.tool) && !expanded;
        const height = expanded ? 'auto' : '0px';
        const overflow = expanded ? 'visible' : 'hidden';
        if (!motion && body.style.height !== height) body.style.height = height;
        if (!motion && body.style.overflow !== overflow) body.style.overflow = overflow;
        if (body.style.overflowAnchor !== 'none') body.style.overflowAnchor = 'none';
        if (bodyReady) {
            const react = <ToolBoundary part={part} context={nextContext} fallback={bodyFallback}>
                <ExpandedToolIsland part={part} directory={directory} onToggle={onToggle} onInspect={pinOpen}
                    scriptSource={part !== current.part && isExecuteTool(current.part.tool) ? current.part : undefined}
                    onShowPopup={current.onShowPopup} presentation={presentation} headerActionsSlot={multi ? null : actionsSlot} />
            </ToolBoundary>;
            if (bodyIsland) bodyIsland.update(react);
            else bodyIsland = nextContext.islands.mount(body, react);
        } else if (bodyIsland) {
            bodyIsland.dispose();
            bodyIsland = undefined;
            onFailureChange('body', false);
        }
        if (!bodyReady && presentation && guestToolHeaderReadsOutput(presentation) && toolContentShellChars(part) !== null) {
            const react = <ToolBoundary part={part} context={nextContext}>
                <GuestHeaderContentCompletion part={part} presentation={presentation} />
            </ToolBoundary>;
            if (guestCompletion) guestCompletion.update(react);
            else guestCompletion = nextContext.islands.mount(body, react);
        } else if (guestCompletion) {
            guestCompletion.dispose();
            guestCompletion = undefined;
        }
    };

    const publishControllerState = (props: ToolRowContentProps) => {
        if (disposed) return;
        rowProps = props;
        render(props);
        commitIslands();
    };
    const PublishControllerState = (props: ToolRowContentProps) => {
        usePublishToolRowContent(props, publishControllerState);
        return null;
    };

    function refresh() {
        if (!manual && isExecuteTool(current.part.tool)) {
            const state = current.part.state;
            const live = state.status === 'running' && Array.isArray(state.metadata?.toolCalls) && state.metadata.toolCalls.length > 1;
            if (live !== expanded) {
                expanded = live;
                moveScript();
                bodyReady = live || !!motion;
            }
        }
        const resolver = nextContext.toolRows?.resolvePresentation;
        if (!displayParts || current.part !== snapshotPart || resolver !== presentationResolver) {
            displayParts = toolRowParts(current.part, readPresentation);
            snapshotPart = current.part;
            presentationResolver = resolver;
        }
        const displayPart = displayParts.header;
        const props = { ...current, part: displayPart, isExpanded: expanded, isMobile: nextContext.device.isMobile, onToggle };
        const controller = controllerFor(displayPart);
        if (controller) {
            const key = controller.kind === 'background' ? `background:${controller.shellID}` : controller.kind;
            if (key !== controllerKey) {
                controllerKey = key;
                rowProps = undefined;
            }
            const react = <ToolBoundary part={displayPart} context={nextContext} fallback={controllerFallback}>
                <ToolControllerIsland {...props} controller={controller} Content={PublishControllerState} />
            </ToolBoundary>;
            if (controllerIsland) controllerIsland.update(react);
            else controllerIsland = nextContext.islands.mount(element, react);
            render(rowProps ?? props);
        } else {
            controllerIsland?.dispose();
            controllerIsland = undefined;
            controllerKey = undefined;
            onFailureChange('controller', false);
            rowProps = undefined;
            render(props);
        }
    }

    refresh();
    return {
        element,
        update(next, nextCtx) {
            if (current.part.id !== next.part.id || current.part.messageID !== next.part.messageID) {
                cancelMount?.();
                cancelMount = undefined;
                motion?.finish();
                expanded = isToolExpandedInCache(next.part.messageID, next.part.id);
                manual = expanded;
                bodyReady = expanded;
                rowProps = undefined;
            }
            current = next;
            nextContext = nextCtx;
            refresh();
        },
        dispose() {
            disposed = true;
            motion?.finish();
            cancelMount?.();
            bodyIsland?.dispose();
            controllerIsland?.dispose();
            guestCompletion?.dispose();
            subtask.onpointerdown = null;
            subtask.onclick = null;
            busy.dispose();
            duration.dispose();
            icon.dispose();
            patchIcon.dispose();
            files.dispose();
        },
    };
}
