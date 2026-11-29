import type { ComponentProps } from 'react';
import { shallow } from 'zustand/shallow';
import { ErrorResponseDetails } from '../../../ErrorResponseDetails';
import { MessageFilesDisplay } from '../../../FileAttachment';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { modelVariantNames } from '@/lib/modelVariants';
import { assistantErrorNotice } from '@/lib/messages/assistantError';
import { assistantTextSegments, flattenAssistantTextParts } from '@/lib/messages/messageText';
import { findCatalogModel, type Part } from '@/lib/opencode/model';
import { useSelectionStore } from '@/sync/selection-store';
import { useUIStore } from '@/stores/useUIStore';
import type { ReviewTransferDirection } from '@/lib/reviewFlow';
import type { ChatMessageEntry, TurnGroupingContext } from '../../../lib/turns/types';
import { AssistantErrorText, type AssistantBodySlots } from '../../../message/body/AssistantMessageBody';
import { INLINE_MESSAGE_ACTIONS_CLASS_NAME } from '../../../message/body/messageBodyStyles';
import { copyAssistantText } from '../../../message/copyAssistantText';
import { isHiddenUserMessage } from '../../../message/hiddenUserMessage';
import { deriveMessageRole } from '../../../message/messageRole';
import { filterVisibleParts, isEmptyTextPart } from '../../../message/partUtils';
import { areRelevantTurnGroupingContextsEqual } from '../../../message/renderCompare';
import type { StreamPhase, ToolPopupContent } from '../../../message/types';
import { messageSelectionKey } from '@/stores/useMessageSelectionStore';
import { el, iconElement, islandHost, syncAttribute, syncClass } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext, NativeView } from '../types';
import { AssistantControls, AssistantPopup, AssistantSelectionMenu } from './assistantIslands';
import { createAssistantParts, type AssistantRowValues } from './assistantParts';
import { createNativeAssistantFooter } from './assistantFooter';

export type AssistantMessageInput = AssistantRowValues & {
    message: ChatMessageEntry;
    nextMessage?: ChatMessageEntry;
    turnGroupingContext?: TurnGroupingContext;
    assistantHeaderMessageId?: string;
    isInActiveTurn?: boolean;
    activeStreamingPhase?: StreamPhase | null;
    reviewTransferDirection?: ReviewTransferDirection | null;
};

const emptyParts: Part[] = [];
const sameParts = (a: readonly Part[], b: readonly Part[]) => a.length === b.length && a.every((part, index) => part === b[index]);

type ControlProps = ComponentProps<typeof AssistantControls>;

function sameControls(prev: ControlProps | undefined, next: ControlProps): boolean {
    if (!prev) return false;
    const { parts: prevParts, turnGroupingContext: prevTurn, ...prevProps } = prev;
    const { parts: nextParts, turnGroupingContext: nextTurn, ...nextProps } = next;
    return shallow(prevProps, nextProps) && sameParts(prevParts, nextParts)
        && areRelevantTurnGroupingContextsEqual(prevTurn, nextTurn, next.messageId, false);
}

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
    const readMessage = () => current.message;
    let controls: IslandHandle | undefined;
    let controlProps: ControlProps | undefined;
    const controlsHost = el('div');
    let selectionMenu: IslandHandle | undefined;
    let popup: IslandHandle | undefined;
    let popupContent: ToolPopupContent | undefined;
    const popupHost = el('div');
    let popupMobile: boolean | undefined;
    const onPopupOpenChange = (open: boolean) => {
        if (popupContent) updatePopup({ ...popupContent, open });
        useUIStore.getState().setImagePreviewOpen(open);
    };
    function updatePopup(content: ToolPopupContent) {
        popupMobile = context.device.isMobile;
        popupContent = content;
        const view = <AssistantPopup content={content} isMobile={popupMobile} onOpenChange={onPopupOpenChange} />;
        if (popup) popup.update(view);
        else popup = context.islands.mount(popupHost, view);
        context.islands.requestCommit?.();
    }
    const showPopup = (content: ToolPopupContent) => {
        updatePopup(content);
        useUIStore.getState().setImagePreviewOpen(true);
    };
    const parts = createAssistantParts(content, partsEnd, showPopup);
    const actions = el('div', INLINE_MESSAGE_ACTIONS_CLASS_NAME, { 'data-message-actions': 'true' });
    const actionGroup = el('div', 'flex items-center gap-1.5', { 'data-message-action-group': 'true' });
    actions.append(actionGroup);
    let footer: ReturnType<typeof createNativeAssistantFooter> | undefined;
    let slots: AssistantBodySlots | undefined;

    let rawParts: Part[] | undefined;
    let visibleParts: Part[] = emptyParts;
    let renderableParts: Part[] = emptyParts;
    let showReasoning: boolean | undefined;
    let displayAgent: string | undefined;
    let displayProvider: string | undefined;
    let displayModel: string | undefined;
    let messageId: string | undefined;
    let errorText: string | undefined;
    let errorBody: string | undefined;
    let errorView: {
        element: HTMLElement;
        text: IslandHandle;
        details?: IslandHandle;
    } | undefined;
    let filesView: { node: HTMLElement; handle: IslandHandle; files: Part[] } | undefined;
    const readText = () => errorText && errorText.trim().length > 0 ? errorText : flattenAssistantTextParts(visibleParts);
    const copyMessage = async () => (await copyAssistantText(readText())).ok;
    const copyTurn = async () => (await copyAssistantText(
        [...(current.turnGroupingContext?.earlierAssistantText ?? []), readText()].filter(Boolean).join('\n\n'),
    )).ok;

    function updateError(text: string | undefined, response: string | undefined) {
        if (!text) {
            errorView?.text.dispose();
            errorView?.details?.dispose();
            errorView?.element.remove();
            errorView = undefined;
            return;
        }
        if (!errorView) {
            const wrapper = el('div', 'group/assistant-text relative mt-3 max-w-full break-words rounded-2xl bg-[var(--status-info-background)] px-4 py-3 text-base leading-relaxed');
            const label = el('div', 'flex items-center gap-3');
            const textHost = el('div', 'min-w-0 flex-1 break-words');
            label.append(iconElement('information', 'size-4 shrink-0 text-[var(--status-info)]'), textHost);
            wrapper.append(label);
            errorView = {
                element: wrapper,
                text: context.islands.mount(textHost, <AssistantErrorText text={text} onShowPopup={showPopup} />),
            };
            content.append(wrapper);
        } else if (text !== errorText) {
            errorView.text.update(<AssistantErrorText text={text} onShowPopup={showPopup} />);
        }
        if (response && (!errorView.details || response !== errorBody)) {
            const view = <ErrorResponseDetails body={response} className="mt-1 ps-7" />;
            if (errorView.details) errorView.details.update(view);
            else {
                const host = islandHost();
                errorView.element.append(host);
                const handle = context.islands.mount(host, view);
                errorView.details = {
                    update: handle.update,
                    dispose: () => {
                        handle.dispose();
                        host.remove();
                    },
                };
            }
        } else if (!response && errorView.details) {
            errorView.details.dispose();
            errorView.details = undefined;
        }
    }

    function updateFiles(isSliceEnd: boolean) {
        const files = isSliceEnd ? visibleParts.filter((part) => part.type === 'file' && (part.mime || part.url)) : emptyParts;
        if (!files.length) {
            filesView?.handle.dispose();
            filesView?.node.remove();
            filesView = undefined;
        } else if (!filesView) {
            const node = islandHost();
            filesView = { files, node, handle: context.islands.mount(node, <MessageFilesDisplay files={files} onShowPopup={showPopup} />) };
        } else if (!sameParts(filesView.files, files)) {
            filesView.files = files;
            filesView.handle.update(<MessageFilesDisplay files={files} onShowPopup={showPopup} />);
        }
    }

    function update(input: AssistantMessageInput, nextContext: NativeContext) {
        current = input;
        context = nextContext;
        const { message, nextMessage, slice, turnGroupingContext: turn } = input;
        const info = message.info;
        const { id, sessionID: sessionId } = info;
        if (messageId !== id) {
            messageId = id;
            const menu = <AssistantSelectionMenu contentRef={contentRef} messageId={id} />;
            if (selectionMenu) selectionMenu.update(menu);
            else selectionMenu = context.islands.mount(el('div'), menu);
            displayAgent = displayProvider = displayModel = undefined;
        }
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
        updateError(isSliceEnd ? error : undefined, response);
        errorText = error;
        errorBody = response;
        const surface = context.assistant?.surface ?? 'default';
        const hasText = Boolean(error?.trim()) || ((completed || stop) && assistantTextSegments(visibleParts).length > 0);
        const hasFooter = Boolean(turn?.isLastAssistantInTurn && hasText && (stop || error) && surface !== 'peek');
        const showFooter = hasFooter && isSliceEnd;
        const showActions = Boolean(context.settings?.showSplitAssistantMessageActions && hasText && completed && surface !== 'peek' && !hasFooter);
        if (!showActions) actions.remove();
        const lastTextIndex = parts.update({
            ...input, messageId: id, sessionId, parts: renderableParts, hasStopFinish: stop, streamPhase: stop ? 'completed' : streamPhase,
            answerSelectionKey: turn?.turnId ? messageSelectionKey('answer', turn.turnId) : null,
            actions: showActions ? actions : null,
        }, context);

        const { isMobile, isTablet, hasTouchInput } = context.device;
        if (popup && popupContent && popupMobile !== isMobile) updatePopup(popupContent);
        const touchActions = isMobile || isTablet || hasTouchInput;
        if (showFooter) {
            if (!footer || footer.touchActions !== touchActions) {
                footer?.dispose();
                footer = createNativeAssistantFooter(touchActions);
            }
            footer.update(surface !== 'mini-chat' && stop, turn, context);
        } else if (footer) {
            footer.dispose();
            footer = undefined;
        }
        updateFiles(isSliceEnd);
        const tail = [];
        if (filesView) tail.push(filesView.node);
        if (showActions && isSliceEnd && lastTextIndex < 0) tail.push(actions);
        else if (actions.parentNode === inner) actions.remove();
        if (footer) tail.push(footer.element);
        let after: ChildNode = content;
        for (const node of tail) {
            if (after.nextSibling !== node) after.after(node);
            after = node;
        }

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
        const footerSlots = footer?.slots ?? null;
        if (!slots || slots.actions !== actionSlot || slots.footer !== footerSlots) {
            slots = { contentRef, textRef: parts.textRef, actions: actionSlot, footer: footerSlots };
        }
        if (!actionSlot && !footerSlots) {
            controls?.dispose();
            controls = undefined;
            controlProps = undefined;
            return;
        }
        const props: ControlProps = {
            slots, sessionId, messageId: id, slice, readMessage, onShowPopup: showPopup,
            parts: renderableParts.filter((part) => part.type === 'text'),
            isMessageCompleted: completed,
            messageFinish: finish,
            messageCompletedAt: completedAt,
            messageCreatedAt: createdAt,
            isMobile, alwaysShowActions: isMobile || isTablet, hasTouchInput,
            hasTextContent: hasText, onCopyMessage: copyMessage, onCopyTurn: turn?.earlierAssistantText ? copyTurn : undefined,
            turnGroupingContext: turn,
            reviewTransferDirection: input.reviewTransferDirection,
            footerProviderID: displayProvider, footerModelName: displayModel,
            footerAgentName: displayAgent, footerVariant: variant,
            errorMessage: error,
        };
        if (!controls || !sameControls(controlProps, props)) {
            const view = <AssistantControls {...props} />;
            if (controls) controls.update(view);
            else controls = context.islands.mount(controlsHost, view);
            controlProps = props;
        }
    }

    update(initial, initialContext);
    return {
        element,
        update,
        dispose() {
            parts.dispose();
            footer?.dispose();
            controls?.dispose();
            selectionMenu?.dispose();
            popup?.dispose();
            if (popupContent?.open) useUIStore.getState().setImagePreviewOpen(false);
            errorView?.text.dispose();
            errorView?.details?.dispose();
            filesView?.handle.dispose();
        },
    };
}
