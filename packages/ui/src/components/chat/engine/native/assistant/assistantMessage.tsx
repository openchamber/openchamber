import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { modelVariantNames } from '@/lib/modelVariants';
import { shownEffortLabel } from '@/components/chat/mobileControlsUtils';
import { assistantErrorNotice } from '@/lib/messages/assistantError';
import { assistantTextSegments, flattenAssistantTextParts } from '@/lib/messages/messageText';
import { findCatalogModel, type FilePart, type Part } from '@/lib/opencode/model';
import { useSelectionStore } from '@/sync/selection-store';
import type { ReviewTransferDirection } from '@/lib/reviewFlow';
import type { MessageSlice } from '../../../lib/turns/timelineRows';
import type { ChatMessageEntry, TurnGroupingContext } from '../../../lib/turns/types';
import { INLINE_MESSAGE_ACTIONS_CLASS_NAME } from '../../../message/body/messageBodyStyles';
import { copyAssistantText } from '../../../message/copyAssistantText';
import { isHiddenUserMessage } from '../../../message/hiddenUserMessage';
import { deriveMessageRole } from '../../../message/messageRole';
import { filterVisibleParts, isEmptyTextPart } from '../../../message/partUtils';
import type { StreamPhase } from '../../../message/types';
import { messageSelectionKey } from '@/stores/useMessageSelectionStore';
import { el, syncAttribute, syncClass } from '../dom';
import type { NativeContext, NativeView } from '../types';
import type { IslandSink } from '../islandHub';
import { createMessagePopup } from '../messagePopup';
import { createAssistantActions } from './assistantActions';
import { formatTimestampForDisplay } from '../../../message/timeFormat';
import { createAssistantParts } from './assistantParts';
import { createNativeAssistantFooter } from './assistantFooter';
import { createAssistantError } from './assistantError';
import { createAssistantFiles } from './assistantFiles';
import { formatMinutesOrHours } from '@/lib/timeFormat';
import { GROW_DURATION_S, HeightMotion, prefersReducedMotion } from '../../heightMotion';

export type AssistantMessageInput = {
    slice?: MessageSlice | null;
    rollingPreview?: boolean;
    message: ChatMessageEntry;
    nextMessage?: ChatMessageEntry;
    turnGroupingContext?: TurnGroupingContext;
    assistantHeaderMessageId?: string;
    isInActiveTurn?: boolean;
    activeStreamingPhase?: StreamPhase | null;
    reviewTransferDirection?: ReviewTransferDirection | null;
};

const emptyParts: Part[] = [];

const finishedOnScreen = new WeakMap<IslandSink, Set<string>>();

const markFinishedOnScreen = (list: IslandSink, messageId: string): void => {
    const ids = finishedOnScreen.get(list) ?? new Set<string>();
    finishedOnScreen.set(list, ids);
    ids.add(messageId);
    queueMicrotask(() => ids.delete(messageId));
};

function growIn(node: HTMLElement): HTMLElement | null {
    if (!node.parentNode || prefersReducedMotion()) return null;
    const box = el('div', 'flow-root');
    node.replaceWith(box);
    box.append(node);
    let marginSum: number | null = null;
    new HeightMotion({
        element: box,
        from: 0,
        open: true,
        durationS: GROW_DURATION_S,
        fold: false,
        natural: () => {
            if (node.parentNode !== box) return 0;
            if (marginSum === null) {
                const { marginTop, marginBottom } = getComputedStyle(node);
                marginSum = (Number.parseFloat(marginTop) || 0) + (Number.parseFloat(marginBottom) || 0);
            }
            return node.offsetHeight + marginSum;
        },
        viewport: () => box.closest('[data-transcript]')?.getBoundingClientRect() ?? null,
        onRest: () => {
            if (node.parentNode === box) box.replaceWith(node);
            else box.remove();
        },
    });
    return box;
}

function formatDuration(ms: number) {
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
    return formatMinutesOrHours(Math.round(ms / 1000));
}

const sameSlice = (a: MessageSlice | null | undefined, b: MessageSlice | null | undefined): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.index === b.index
        && a.count === b.count
        && a.from?.partId === b.from?.partId
        && a.from?.offset === b.from?.offset
        && a.to?.partId === b.to?.partId
        && a.to?.offset === b.to?.offset;
};

const sameTurnGrouping = (a: TurnGroupingContext | undefined, b: TurnGroupingContext | undefined): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.turnId === b.turnId
        && a.snapshotTurnId === b.snapshotTurnId
        && a.isFirstAssistantInTurn === b.isFirstAssistantInTurn
        && a.isLastAssistantInTurn === b.isLastAssistantInTurn
        && a.footerMovesOn === b.footerMovesOn
        && a.opensAnswerText === b.opensAnswerText
        && a.earlierAssistantText === b.earlierAssistantText
        && a.isLatestTurn === b.isLatestTurn
        && a.summaryBody === b.summaryBody
        && a.headerMessageId === b.headerMessageId
        && a.hasTools === b.hasTools
        && a.hasReasoning === b.hasReasoning
        && a.changedFiles === b.changedFiles
        && a.userMessageCreatedAt === b.userMessageCreatedAt
        && a.assistantVariant === b.assistantVariant
        && a.isWorking === b.isWorking;
};

export function createNativeAssistantMessage(initial: AssistantMessageInput, initialContext: NativeContext): NativeView<AssistantMessageInput> {
    const element = el('div');
    const column = el('div', 'chat-message-column relative');
    const position = el('div', 'relative');
    const body = el('div', 'relative w-full group/message', { 'data-message-text-export-root': 'true', 'data-chat-quote-root': 'true' });
    body.style.contain = 'layout';
    const inner = el('div');
    const content = el('div', 'message-content-text leading-relaxed overflow-hidden text-foreground/90 [&_p:last-child]:mb-0 [&_ul:last-child]:mb-0 [&_ol:last-child]:mb-0');
    const partsEnd = document.createComment('');
    content.append(partsEnd);
    inner.append(content);
    body.append(inner);
    position.append(body);
    column.append(position);
    element.append(column);

    const contentRef = { current: body };
    let current = initial;
    let context = initialContext;
    const popup = createMessagePopup(element);
    const showPopup = popup.show;
    const parts = createAssistantParts(content, partsEnd, showPopup);
    const actions = el('div', INLINE_MESSAGE_ACTIONS_CLASS_NAME, { 'data-message-actions': 'true' });
    const actionGroup = el('div', 'flex items-center gap-1.5', { 'data-message-action-group': 'true' });
    actions.append(actionGroup);
    let footer: ReturnType<typeof createNativeAssistantFooter> | undefined;
    let drawn = false;
    let stopped = false;
    let footerBox: HTMLElement | null = null;
    const dropFooter = () => {
        footer?.dispose();
        footer = undefined;
        footerBox?.remove();
        footerBox = null;
    };

    let rawParts: Part[] | undefined;
    let visibleParts: Part[] = emptyParts;
    let renderableParts: Part[] = emptyParts;
    let showReasoning: boolean | undefined;
    let displayAgent: string | undefined;
    let displayProvider: string | undefined;
    let displayModel: string | undefined;
    let messageId: string | undefined;
    let errorText: string | undefined;
    let errorView: ReturnType<typeof createAssistantError> | undefined;
    let filesView: ReturnType<typeof createAssistantFiles> | undefined;
    const readText = () => {
        const text = flattenAssistantTextParts(visibleParts);
        return text.length > 0 ? text : (errorText?.trim() ? errorText : '');
    };
    const copyMessage = async () => (await copyAssistantText(readText())).ok;
    const copyTurn = async () => (await copyAssistantText(
        [...(current.turnGroupingContext?.earlierAssistantText ?? []), readText()].filter(Boolean).join('\n\n'),
    )).ok;

    const controls = createAssistantActions({ contentRef, textRef: parts.textRef, copyMessage, copyTurn });

    function updateFiles(isSliceEnd: boolean) {
        const files = isSliceEnd ? visibleParts.filter((part): part is FilePart => part.type === 'file' && Boolean(part.mime || part.url)) : [];
        if (!files.length) {
            filesView?.dispose();
            filesView = undefined;
        } else {
            filesView ??= createAssistantFiles(showPopup, context);
            filesView.update(files, context);
        }
    }

    function update(input: AssistantMessageInput, nextContext: NativeContext) {
        if (
            drawn
            && context === nextContext
            && input.message === current.message
            && input.message.parts === rawParts
            && input.nextMessage === current.nextMessage
            && input.isInActiveTurn === current.isInActiveTurn
            && input.activeStreamingPhase === current.activeStreamingPhase
            && input.reviewTransferDirection === current.reviewTransferDirection
            && input.rollingPreview === current.rollingPreview
            && input.assistantHeaderMessageId === current.assistantHeaderMessageId
            && sameSlice(input.slice, current.slice)
            && sameTurnGrouping(input.turnGroupingContext, current.turnGroupingContext)
        ) {
            return;
        }
        current = input;
        context = nextContext;
        const { message, nextMessage, slice, turnGroupingContext: turn } = input;
        const info = message.info;
        const { id, sessionID: sessionId } = info;
        if (messageId !== id) {
            popup.dispose();
            errorView?.dispose();
            errorView = undefined;
            messageId = id;
            displayAgent = displayProvider = displayModel = undefined;
        }
        popup.update(nextContext);
        const requestedReasoning = context.settings?.showReasoningTraces ?? true;
        if (rawParts !== message.parts || showReasoning !== requestedReasoning) {
            rawParts = message.parts;
            showReasoning = requestedReasoning;
            visibleParts = filterVisibleParts(rawParts, { includeReasoning: showReasoning });
            renderableParts = visibleParts.filter((part) => !isEmptyTextPart(part));
        }

        const assistant = info.role === 'assistant' ? info : undefined;
        const completedAt = assistant?.time?.completed;
        const createdAt = info.time?.created;
        const completed = (completedAt ?? 0) > 0;
        const finish = assistant?.finish;
        const stop = finish === 'stop';
        const streamPhase = completed || !input.isInActiveTurn ? 'completed' : input.activeStreamingPhase ?? 'streaming';
        const followed = turn ? !turn.isLastAssistantInTurn : nextMessage && deriveMessageRole(nextMessage.info).role === 'assistant';
        const sliceName = slice?.from ? `${slice.from.partId}:${slice.from.offset}` : undefined;
        const isSliceEnd = !slice?.to;
        syncClass(element, turn || followed || isHiddenUserMessage(nextMessage) ? 'group w-full pt-0 pb-0' : 'group w-full pt-0 pb-2');
        syncAttribute(element, 'id', sliceName ? undefined : `message-${id}`);
        syncAttribute(element, 'data-message-id', id);
        syncAttribute(element, 'data-message-slice', sliceName);
        syncAttribute(element, 'data-message-continues', slice?.to ? '' : undefined);
        syncAttribute(element, 'data-message-row', slice ? `${slice.index}/${slice.count}` : undefined);

        const error = followed ? undefined : assistantErrorNotice(info)?.text;
        const response = error ? assistant?.error?.response?.body.trim() || undefined : undefined;
        if (isSliceEnd && error) {
            if (!errorView) {
                errorView = createAssistantError(id, showPopup);
                content.append(errorView.element);
            }
            errorView.update(error, response, context);
        } else if (errorView) {
            errorView.dispose();
            errorView = undefined;
        }
        errorText = error;
        const surface = context.assistant?.surface ?? 'default';
        const hasText = Boolean(error?.trim()) || ((completed || stop) && assistantTextSegments(visibleParts).length > 0);
        const hasFooter = Boolean(turn?.isLastAssistantInTurn && !turn.footerMovesOn && hasText && (stop || error));
        const showFooter = hasFooter && isSliceEnd;
        const showActions = Boolean(hasText && completed && !hasFooter && (surface === 'peek' || context.settings?.showSplitAssistantMessageActions));
        if (!showActions) actions.remove();
        const lastTextIndex = parts.update({
            ...input, messageId: id, sessionId, parts: renderableParts, streamPhase: stop ? 'completed' : streamPhase,
            answerSelectionKey: (surface !== 'peek' || context.assistant?.btwForward) && turn?.turnId ? messageSelectionKey('answer', turn.turnId) : null,
            actions: showActions ? actions : null,
        }, context);

        const { isMobile, isTablet, hasTouchInput } = context.device;
        const touchActions = isMobile || isTablet || hasTouchInput;
        if (stop && !stopped && drawn) markFinishedOnScreen(context.islands, id);
        stopped = stop;
        const footerArrives = showFooter && !footer && (drawn || finishedOnScreen.get(context.islands)?.has(id));
        if (showFooter) {
            if (!footer || footer.touchActions !== touchActions) {
                dropFooter();
                footer = createNativeAssistantFooter(touchActions);
            }
            footer.update(surface !== 'mini-chat' && stop, turn, context);
        } else if (footer) {
            dropFooter();
        }
        updateFiles(isSliceEnd);
        const tail = [];
        if (filesView) tail.push(filesView.element);
        if (showActions && isSliceEnd && lastTextIndex < 0) tail.push(actions);
        else if (actions.parentNode === inner) actions.remove();
        if (footerBox && footer?.element.parentNode !== footerBox) footerBox = null;
        if (footer) tail.push(footerBox ?? footer.element);
        let after: ChildNode = content;
        for (const node of tail) {
            if (after.nextSibling !== node) after.after(node);
            after = node;
        }
        if (footerArrives && footer) footerBox = growIn(footer.element);

        const environment = context.assistant;
        const agent = assistant?.agent.trim() || (input.isInActiveTurn ? environment?.currentAgent || environment?.savedAgent : undefined);
        const selections = useSelectionStore.getState();
        const agentModel = agent ? selections.getAgentModelForSession(sessionId, agent) : undefined;
        const candidate = agentModel?.providerId && agentModel.modelId ? agentModel : selections.getSessionModelSelection(sessionId);
        const selected = candidate?.providerId && candidate.modelId ? candidate : undefined;
        const provider = assistant?.providerID?.trim() || selected?.providerId;
        const model = assistant?.modelID?.trim() || selected?.modelId;
        const providerInfo = environment?.providers.find((entry) => entry.id === provider);
        const modelName = getProviderModelDisplayName(providerInfo, model) || undefined;
        displayAgent = agent ?? displayAgent;
        displayProvider = provider ?? displayProvider;
        displayModel = modelName ?? displayModel;
        const hasVariants = model && modelVariantNames(findCatalogModel(providerInfo?.models, model)).length > 0;
        const variant = hasVariants ? (assistant?.variant?.trim() || turn?.assistantVariant || 'Default') : undefined;

        const actionSlot = actions.parentNode ? actionGroup : null;
        if (!actionSlot && !footer) {
            controls.dispose();
            return;
        }
        const time = completed && completedAt !== undefined ? completedAt : createdAt;
        const timestamp = time && time > 0 ? formatTimestampForDisplay(time, context.settings?.timeFormatPreference ?? 'auto') || null : null;
        const userCreatedAt = turn?.userMessageCreatedAt;
        const duration = stop && completedAt !== undefined && userCreatedAt !== undefined && completedAt > userCreatedAt
            ? formatDuration(completedAt - userCreatedAt) : undefined;
        const effort = variant ? shownEffortLabel(variant) : undefined;
        footer?.facts.update({ modelName: displayModel, provider: displayProvider, agentName: displayAgent, effort, duration, timestamp }, context);
        const parent = footer?.actions ?? actionSlot;
        if (parent) controls.update({ row: input, context, parent, footer: Boolean(footer), sheet: Boolean(footer && touchActions),
            copyable: completed && hasText, parts: renderableParts, forwardText: flattenAssistantTextParts(renderableParts).trim(), timestamp });
    }

    update(initial, initialContext);
    drawn = true;
    return {
        element,
        update,
        dispose() {
            parts.dispose();
            dropFooter();
            controls.dispose();
            popup.dispose();
            errorView?.dispose();
            filesView?.dispose();
        },
    };
}
