import { Checkbox } from '@/components/ui/checkbox';
import { z } from 'zod';
import { observeRoundedBox } from '@/hooks/useRoundedBox';
import { remainingSteerWaitGrace } from '@/hooks/useShownSteerWait';
import { flattenUserTextParts } from '@/lib/messages/messageText';
import { isWaitingSteer, type Message, type Part } from '@/lib/opencode/model';
import { readPromptOrigin, type PromptOrigin } from '@/lib/opencode/prompt-origin';
import { readSourceControlProvider } from '@/lib/source-control/providers/registry';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { messageSelectionKey, useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { isCachedTranscriptRecord } from '@/sync/transcript-cache';
import type { MessageSlice } from '../../../lib/turns/timelineRows';
import type { TurnGroupingContext } from '../../../lib/turns/types';
import { isHiddenUserMessage } from '../../../message/hiddenUserMessage';
import { deriveMessageRole } from '../../../message/messageRole';
import { normalizeUserDisplayParts } from '../../../message/normalizeUserDisplayParts';
import { filterVisibleParts, normalizeParts } from '../../../message/partUtils';
import { steerOutlinePath, STEER_OUTLINE_DASHARRAY, STEER_OUTLINE_STROKE } from '../../../message/steerOutlinePath';
import type { AgentMentionInfo } from '../../../message/types';
import { MESSAGE_SELECT_UNIT_ATTRIBUTE } from '../../../messageSelection/useMessageSelectionClicks';
import { el, islandHost, setAttributes, syncAttribute, syncClass, syncText } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext, NativeView } from '../types';
import { createMessagePopup } from '../messagePopup';
import { UserMessageActions } from './UserMessageIslands';
import { createUserMessageBody } from './userMessageBody';

export type UserMessageInput = {
    message: { info: Message; parts: Part[] };
    slice?: MessageSlice | null;
    turnGroupingContext?: TurnGroupingContext;
    animateUserOnMount?: boolean;
    onUserAnimationConsumed?: (messageId: string) => void;
    visibleParts?: Part[];
    agentMention?: AgentMentionInfo;
    isPending?: boolean;
    historyActionsLocked?: boolean;
    messageCreatedAt?: number | null;
    promptOrigin?: PromptOrigin;
    showSelectionCheckbox?: boolean;
};

export interface NativeUserMessage extends NativeView<UserMessageInput> {
    readonly hidden: boolean;
}

function createdAtOf(input: UserMessageInput): number | null {
    return input.messageCreatedAt === undefined ? input.message.info.time?.created ?? null : input.messageCreatedAt;
}

const agentSourceSchema = z.object({ value: z.string() });

function agentMentionOf(parts: Part[]): AgentMentionInfo | undefined {
    const mention = parts.find((part) => part.type === 'agent');
    if (!mention?.name) return undefined;
    const value = 'source' in mention ? agentSourceSchema.safeParse(mention.source).data?.value : undefined;
    return { name: mention.name, token: value?.trim() ? value : `@${mention.name}` };
}

function installOutline(bubble: HTMLElement): () => void {
    const outline = el('span', 'pointer-events-none absolute -inset-px rounded-[inherit] text-foreground', { 'aria-hidden': 'true' });
    bubble.prepend(outline);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('class', 'absolute inset-0 overflow-visible');
    setAttributes(path, {
        fill: 'none', 'stroke-width': String(STEER_OUTLINE_STROKE), stroke: 'currentColor',
        'stroke-opacity': '0.28', 'stroke-dasharray': STEER_OUTLINE_DASHARRAY,
    });
    svg.append(path);
    const stopObserving = observeRoundedBox(outline, (box) => {
        if (box.width <= 0 || box.height <= 0) {
            svg.remove();
            return;
        }
        const geometry = steerOutlinePath(box);
        setAttributes(svg, { width: String(box.width), height: String(box.height) });
        setAttributes(path, { d: geometry.d, pathLength: String(geometry.pathLength) });
        if (!svg.parentElement) outline.append(svg);
    });
    return () => {
        stopObserving();
        outline.remove();
    };
}

export function createNativeUserMessage(initial: UserMessageInput, initialContext: NativeContext): NativeUserMessage {
    const element = el('div');
    const column = el('div', 'chat-message-column relative');
    const shell = el('div');
    const width = el('div');
    const bubble = el('div', undefined, { 'data-user-message-bubble': '' });
    bubble.style.backgroundColor = 'var(--chat-user-message-bg)';
    bubble.style.borderRadius = 'var(--radius-xl)';
    bubble.style.borderBottomRightRadius = 'var(--radius-sm)';
    const status = el('span', 'sr-only', { role: 'status' });
    const popup = createMessagePopup(element);
    const body = createUserMessageBody(popup.show);
    bubble.append(body.element);
    width.append(bubble);
    shell.append(width);

    let context = initialContext;
    let hidden = true;
    let actions: IslandHandle | undefined;
    const actionsHost = islandHost();
    let selectionMark: HTMLElement | undefined;
    let selectionCheckbox: IslandHandle | undefined;
    let selectionKey: string | undefined;
    let selectionFlag: boolean | undefined;
    let showCheckbox = true;
    let selectionTranslator = context.i18n.t;
    let waiting = false;
    let shown = false;
    let cancelGrace: (() => void) | undefined;
    let removeOutline: (() => void) | undefined;
    let cancelAnimationFrame: (() => void) | undefined;
    let animated: boolean | undefined;
    let notified = false;
    let previousInput: UserMessageInput | undefined;
    let previousContext: NativeContext | undefined;
    let info: Message | undefined;
    let sourceParts: Part[] | undefined;
    let projected: Part[] | undefined;
    let normalized: Part[] = [];
    let visible: Part[] = [];
    let mention: AgentMentionInfo | undefined;
    let origin: PromptOrigin | undefined;
    let text = '';
    const firstCreatedAt = createdAtOf(initial);

    const syncWaiting = () => {
        const show = waiting && shown;
        syncClass(bubble, `px-5 py-3 shadow-none border ${show ? 'relative border-transparent' : 'border-primary/5'}`);
        syncAttribute(bubble, 'data-user-message-waiting', show ? '' : undefined);
        if (waiting) {
            if (!status.parentElement) width.prepend(status);
            syncText(status, show ? context.i18n.t('chat.messageBody.status.waitingForAgent') : '');
        } else {
            status.remove();
        }
        if (show && !hidden) removeOutline ??= installOutline(bubble);
        else {
            removeOutline?.();
            removeOutline = undefined;
        }
    };
    const setWaiting = (pending: boolean) => {
        if (waiting !== pending) {
            waiting = pending;
            cancelGrace?.();
            cancelGrace = undefined;
            const grace = remainingSteerWaitGrace(firstCreatedAt);
            shown = pending && grace === 0;
            if (pending && grace > 0) cancelGrace = afterDelay(grace, () => {
                cancelGrace = undefined;
                shown = true;
                syncWaiting();
            });
        }
        syncWaiting();
    };

    const animateShell = (animateOnMount: boolean) => {
        if (animated !== undefined) return;
        animated = animateOnMount && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!animated) {
            column.append(shell);
            return;
        }
        const motion = el('div', 'w-full transition-all duration-300 ease-out opacity-0 translate-y-2');
        motion.append(shell);
        column.append(motion);
        cancelAnimationFrame = onNextFrame(() => {
            cancelAnimationFrame = undefined;
            syncClass(motion, 'w-full transition-all duration-300 ease-out opacity-100 translate-y-0');
        });
    };

    const syncSelection = (key: string | undefined, checked: boolean | undefined, checkbox: boolean, sessionId: string) => {
        syncAttribute(shell, MESSAGE_SELECT_UNIT_ATTRIBUTE, key);
        if (selectionKey === key && selectionFlag === checked && showCheckbox === checkbox && selectionTranslator === context.i18n.t) return;
        selectionKey = key;
        selectionFlag = checked;
        showCheckbox = checkbox;
        selectionTranslator = context.i18n.t;
        if (!key || checked === undefined) {
            selectionCheckbox?.dispose();
            selectionCheckbox = undefined;
            selectionMark?.remove();
            selectionMark = undefined;
            return;
        }
        if (!selectionMark) {
            selectionMark = el('span');
            shell.prepend(selectionMark);
        }
        syncAttribute(selectionMark, 'data-message-selection-mark', checked ? 'selected' : 'unselected');
        syncAttribute(selectionMark, 'hidden', checkbox ? undefined : '');
        syncAttribute(selectionMark, 'class', checkbox
            ? 'oc-message-selection-mark absolute z-10 flex size-5 items-center justify-center top-[0.9375rem]'
            : undefined);
        if (checkbox) {
            const control = <Checkbox checked={checked} onChange={() => useMessageSelectionStore.getState().toggle(sessionId, key)}
                ariaLabel={context.i18n.t('chat.messageSelection.selectPrompt')} className="size-4 min-h-4 min-w-4" iconClassName="[&_svg]:size-3" />;
            if (selectionCheckbox) selectionCheckbox.update(control);
            else selectionCheckbox = context.islands.mount(selectionMark, control);
        } else {
            selectionCheckbox?.dispose();
            selectionCheckbox = undefined;
        }
    };

    const update = (input: UserMessageInput, next: NativeContext) => {
        const oldContext = previousContext;
        const oldInput = previousInput;
        context = next;
        previousContext = next;
        previousInput = input;
        const { message, slice } = input;
        const { id, sessionID } = message.info;
        const pending = input.isPending ?? isWaitingSteer(message.info);
        const creation = createdAtOf(input);

        if (!notified && input.animateUserOnMount && deriveMessageRole(message.info).isUser) {
            notified = true;
            input.onUserAnimationConsumed?.(id);
        }
        if (sourceParts !== message.parts || next.user?.descriptorOf !== oldContext?.user?.descriptorOf) {
            sourceParts = message.parts;
            normalized = normalizeUserDisplayParts(normalizeParts(sourceParts), next.user?.descriptorOf ?? readSourceControlProvider);
            mention = agentMentionOf(normalized);
        }
        if (projected !== input.visibleParts || input.message.parts !== oldInput?.message.parts
            || next.user?.descriptorOf !== oldContext?.user?.descriptorOf || next.settings?.showReasoningTraces !== oldContext?.settings?.showReasoningTraces) {
            projected = input.visibleParts;
            visible = projected ?? filterVisibleParts(normalized, { includeReasoning: next.settings?.showReasoningTraces });
            text = flattenUserTextParts(visible);
        }
        if (info !== message.info) {
            info = message.info;
            origin = readPromptOrigin(info);
        }
        const wasHidden = hidden;
        hidden = visible.length === 0 || (!projected && isHiddenUserMessage(message));
        if (hidden) {
            popup.dispose();
            syncAttribute(element, 'hidden', '');
            syncAttribute(element, 'id', undefined);
            syncAttribute(element, 'data-message-id', undefined);
            syncAttribute(element, 'data-message-row', undefined);
            syncAttribute(element, 'data-message-slice', undefined);
            syncAttribute(element, 'data-message-continues', undefined);
            column.remove();
            actions?.dispose();
            actionsHost.remove();
            actions = undefined;
            if (!wasHidden) body.dispose();
            syncSelection(undefined, undefined, true, sessionID);
            setWaiting(false);
            return;
        }
        popup.update(next);
        syncAttribute(element, 'hidden', undefined);
        if (!column.parentElement) element.append(column);
        animateShell(Boolean(input.animateUserOnMount));
        const { isMobile, isTablet, hasTouchInput } = next.device;
        const surface = next.user?.surface ?? 'default';
        const sliceName = slice?.from ? `${slice.from.partId}:${slice.from.offset}` : undefined;
        syncAttribute(element, 'id', sliceName ? undefined : `message-${id}`);
        syncAttribute(element, 'data-message-id', id);
        syncAttribute(element, 'data-message-slice', sliceName);
        syncAttribute(element, 'data-message-continues', slice?.to ? '' : undefined);
        syncAttribute(element, 'data-message-row', slice ? `${slice.index}/${slice.count}` : undefined);
        syncClass(element, `group w-full ${isMobile ? 'pt-2' : 'pt-4'} pb-0`);
        syncClass(shell, `relative flex flex-col items-end${isMobile ? '' : ' group/user-shell in-data-[turn-sticky-header]:pb-3'}`);
        syncClass(width, `max-w-[85%]${surface === 'peek' ? ' pb-3' : ''}`);

        const selectable = text.length > 0 && (next.user ? next.user.sessionId : next.sessionId) === sessionID
            && surface !== 'mini-chat' && surface !== 'peek';
        const key = selectable ? messageSelectionKey('prompt', id) : undefined;
        const checked = key && next.user?.selecting ? next.user.selectedKeys.has(key) : undefined;
        syncSelection(key, checked, input.showSelectionCheckbox ?? true, sessionID);
        setWaiting(pending);
        body.update({ parts: visible, agentMention: input.agentMention ?? mention, origin: input.promptOrigin ?? origin }, next);

        const actionPropsChanged = !oldInput || oldInput.message.info !== message.info || oldInput.message.parts !== message.parts
            || oldInput.isPending !== input.isPending || oldInput.historyActionsLocked !== input.historyActionsLocked
            || oldInput.messageCreatedAt !== input.messageCreatedAt || oldContext?.device !== next.device
            || (oldContext?.user?.surface ?? 'default') !== surface
            || (oldContext?.user ? oldContext.user.sessionId : oldContext?.sessionId) !== (next.user ? next.user.sessionId : next.sessionId)
            || oldInput.visibleParts !== input.visibleParts || oldContext?.settings?.showReasoningTraces !== next.settings?.showReasoningTraces
            || oldContext?.user?.descriptorOf !== next.user?.descriptorOf;
        if (!actions || actionPropsChanged) {
            const historyLocked = input.historyActionsLocked ?? (pending || isCachedTranscriptRecord(message.info));
            const actionElement = <UserMessageActions message={message} text={text} createdAt={creation}
                historyActionsLocked={historyLocked} pending={pending} isMobile={isMobile}
                alwaysShowActions={isMobile || isTablet} hasTouchInput={hasTouchInput}
                selectMessages={key ? () => useMessageSelectionStore.getState().begin(sessionID, key) : undefined}
                />;
            if (actions) actions.update(actionElement);
            else {
                shell.append(actionsHost);
                actions = context.islands.mount(actionsHost, actionElement);
            }
        }
    };
    update(initial, initialContext);

    return {
        element,
        get hidden() { return hidden; },
        update,
        dispose() {
            popup.dispose();
            cancelGrace?.();
            removeOutline?.();
            cancelAnimationFrame?.();
            actions?.dispose();
            actionsHost.remove();
            selectionCheckbox?.dispose();
            body.dispose();
        },
    };
}
