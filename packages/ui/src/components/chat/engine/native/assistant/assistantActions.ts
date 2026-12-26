import { VOICE_PROVIDER_LABEL_KEYS } from '@/lib/voice/providerLabel';
import { toast } from 'sonner';
import { buttonVariants } from '@/components/ui/button-variants';
import type { IconName } from '@/components/icon/icons';
import { buildGuestMessageItem } from '@/lib/guests/actions';
import { runGuestAction } from '@/lib/guests/run-action';
import { flattenAssistantTextParts } from '@/lib/messages/messageText';
import { MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT } from '@/lib/messages/executionMeta';
import { getMultiRunIdentity } from '@/lib/multirun/identity';
import { openParallelComposer } from '@/lib/multirun/openParallelComposer';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { isCurrentReading, stopReadingUnderKey } from '@/lib/voice/activeReading';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { messageSelectionKey, useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { useUIStore } from '@/stores/useUIStore';
import { setContextObligatoryMessage } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { assistantImageActions } from '../../../message/body/useAssistantImageShare';
import { reviewTransferAction } from '../../../message/body/useReviewTransferAction';
import { imageExportActionKey } from '../../../message/imageExportTarget';
import { copyMessageLinkAction } from '../../../message/useCopyMessageLink';
import { el, iconElement, syncAttribute, syncChildren, syncClass } from '../dom';
import type { OverlayHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { assistantActionDialog, assistantActionOverlay, type MenuOpenKey } from './assistantActionOverlays';
import type { AssistantMessageInput } from './assistantMessage';
import type { Part } from '@/lib/opencode/model';

const focusClass = 'bg-transparent hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring';
const muted = 'text-muted-foreground';
const smallIcon = 'h-3 w-3';
const playingClass = 'text-[var(--primary-text)]';
type MenuKind = Parameters<typeof assistantActionOverlay>[0];
type DialogKind = Parameters<typeof assistantActionDialog>[0];
type Button = {
    id: string; icon: IconName; iconClass?: string; className?: string; label?: string; tooltip?: string;
    disabled?: boolean; hidden?: boolean; pressed?: boolean; menu?: MenuKind; click?: (button: HTMLButtonElement) => void;
};
type ActionInput = {
    row: AssistantMessageInput; context: NativeContext; parent: HTMLElement; footer: boolean; sheet: boolean;
    copyable: boolean; parts: Part[]; forwardText: string; timestamp: string | null;
};

export function createAssistantActions({ contentRef, textRef, copyMessage, copyTurn }: {
    contentRef: { current: HTMLDivElement }; textRef: { current: HTMLDivElement | null };
    copyMessage: () => Promise<boolean>; copyTurn: () => Promise<boolean>;
}) {
    let input: ActionInput | undefined;
    let overlay: { handle: OverlayHandle; anchor: HTMLButtonElement; close: (restore?: boolean) => void;
        menu?: MenuKind; dialog?: DialogKind; key?: MenuOpenKey } | undefined;
    let pinPending = false;
    let imagePending = false;
    let reviewPending = false;
    let copied = false;
    let copyHint = false;
    let readingToken: symbol | undefined;
    let cancelCopy: (() => void) | undefined;
    let cancelHint: (() => void) | undefined;
    let cancelFocus: (() => void) | undefined;
    let generation = 0;
    const buttons = new Map<string, { node: HTMLButtonElement; props: Button; listeners: AbortController; iconKey?: string }>();

    function paintButton(props: Button) {
        let entry = buttons.get(props.id);
        if (!entry) {
            const node = el('button', undefined, { type: 'button', 'data-slot': props.menu === 'sheet' ? 'button' : 'tooltip-trigger', 'data-size': 'icon' });
            const listeners = new AbortController();
            entry = { node, props, listeners };
            const button = entry;
            const options = { signal: listeners.signal };
            const click = (fromKeyboard: boolean) => {
                const action = button.props;
                if (node.disabled) return;
                if (action.menu) openMenu(node, action.menu, fromKeyboard && action.menu !== 'sheet' ? 'ArrowDown' : undefined);
                else action.click?.(node);
            };
            node.addEventListener('pointerdown', (event) => event.stopPropagation(), options);
            node.addEventListener('click', (event) => {
                event.stopPropagation();
                event.preventDefault();
                click(event.detail === 0);
            }, options);
            node.addEventListener('keydown', (event) => {
                if (button.props.menu && button.props.menu !== 'sheet' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                    event.preventDefault();
                    openMenu(node, button.props.menu, event.key);
                }
            }, options);
            if (props.id === 'copy') {
                node.addEventListener('focus', () => { if (!node.disabled) { copyHint = true; paint(); } }, options);
                node.addEventListener('blur', () => { if (!copied) { copyHint = false; paint(); } }, options);
            }
            buttons.set(props.id, entry);
        }
        entry.props = props;
        const node = entry.node;
        const menu = props.menu && props.menu !== 'sheet';
        const base = props.menu === 'sheet' ? 'h-7 w-7 shrink-0' : 'h-6 w-6';
        syncClass(node, cn(buttonVariants({ variant: 'ghost', size: 'icon', className: props.className ?? `${base} ${muted} bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring` })));
        syncAttribute(node, 'aria-label', props.label);
        syncAttribute(node, 'aria-hidden', props.hidden === undefined ? undefined : String(props.hidden));
        syncAttribute(node, 'aria-pressed', props.pressed === undefined ? undefined : String(props.pressed));
        syncAttribute(node, 'aria-haspopup', menu ? 'menu' : undefined);
        syncAttribute(node, 'aria-expanded', menu ? String(overlay?.anchor === node) : undefined);
        syncAttribute(node, 'tabindex', menu ? '0' : undefined);
        syncAttribute(node, 'data-message-action-group', props.menu === 'sheet' ? 'true' : undefined);
        syncAttribute(node, 'data-visible', props.id === 'copy' && (copied || copyHint) ? 'true' : undefined);
        syncAttribute(node, 'data-row-tooltip', props.tooltip);
        if (node.disabled !== Boolean(props.disabled)) node.disabled = Boolean(props.disabled);
        const iconClass = props.iconClass ?? smallIcon;
        const iconKey = `${props.icon}:${iconClass}`;
        if (entry.iconKey !== iconKey) {
            entry.iconKey = iconKey;
            node.replaceChildren(iconElement(props.icon, iconClass));
        }
        return node;
    }

    function open(anchor: HTMLButtonElement, render: (close: () => void) => ReturnType<typeof assistantActionOverlay>,
        presentation: { menu: MenuKind; key?: MenuOpenKey } | { dialog: DialogKind }) {
        const sink = input?.context.overlays;
        if (!sink || !anchor.isConnected) return;
        cancelFocus?.();
        overlay?.close(false);
        const menu = 'menu' in presentation ? presentation.menu : undefined;
        const close = (restore = true) => {
            if (overlay?.close !== close) return;
            const { handle } = overlay;
            overlay = undefined;
            const doc = anchor.ownerDocument;
            const active = doc.activeElement;
            const popupId = anchor.getAttribute('aria-controls');
            const activeInPopup = popupId ? doc.getElementById(popupId)?.contains(active)
                : active?.closest('[role="dialog"]') && !active.contains(anchor);
            handle.close();
            if (restore && (activeInPopup || active === doc.body)) {
                cancelFocus?.();
                cancelFocus = onNextFrame(() => {
                    cancelFocus = undefined;
                    if (anchor.isConnected && (doc.activeElement === doc.body || doc.activeElement === active)) anchor.focus({ preventScroll: true });
                });
            }
            if (menu && menu !== 'sheet') syncAttribute(anchor, 'aria-expanded', 'false');
            syncAttribute(anchor, 'data-popup-open', undefined);
            syncAttribute(anchor, 'aria-controls', undefined);
        };
        overlay = { anchor, handle: sink.open(anchor, render(close)), close, ...presentation };
        if (menu && menu !== 'sheet') syncAttribute(anchor, 'aria-expanded', 'true');
        if (menu) syncAttribute(anchor, 'data-popup-open', '');
    }

    function toggleReading() {
        const messageId = input?.row.message.info.id;
        const env = input?.context.assistant?.controls;
        if (!messageId || !env || !input) return;
        if (env.activeReadingKey === messageId) stopReadingUnderKey(messageId);
        else {
            const text = flattenAssistantTextParts(input.parts);
            if (!text.trim()) return;
            void env.playTTS(messageId, text, { fromUserGesture: true }, (token) => { readingToken = token; });
        }
    }

    function state() {
        if (!input) return undefined;
        const { row, context, copyable, footer } = input;
        const env = context.assistant?.controls;
        if (!env) return undefined;
        const t = context.i18n.t;
        const { id: messageId, sessionID: sessionId, time } = row.message.info;
        const isMiniChatSurface = context.assistant?.surface === 'mini-chat';
        const isPeekSurface = context.assistant?.surface === 'peek';
        const btwForward = isPeekSurface ? context.assistant?.btwForward ?? null : null;
        const isReviewSessionView = row.reviewTransferDirection === 'review-to-original';
        const canUseProjectPlanActions = !env.isVSCode && !isMiniChatSurface && !context.device.isMobile;
        const isFooterTTSPlaying = env.activeReadingKey === messageId;
        const assistantPlanText = flattenAssistantTextParts(input.parts);
        const transfer = isPeekSurface ? undefined : reviewTransferAction({ sessionId, effectiveDirectory: env.effectiveDirectory, assistantPlanText,
            effectiveReviewTransferDirection: !context.device.isMobile && !env.isVSCode ? row.reviewTransferDirection ?? null : null }, t);
        const image = assistantImageActions({ messageId, messageContentRef: contentRef, messageTextContentRef: textRef, assistantTextParts: input.parts,
            earlierAssistantText: row.turnGroupingContext?.earlierAssistantText }, { t, theme: context.assistant?.theme, vscode: env.vscode, sliced: Boolean(row.slice),
            imageExportTarget: env.imageExportTarget, inlineWidgets: context.assistant?.inlineWidgets });
        const onCopyLink = isPeekSurface ? undefined : copyMessageLinkAction(sessionId, messageId, t);
        const onCopyFooter = row.turnGroupingContext?.earlierAssistantText ? copyTurn : copyMessage;
        const turnId = row.turnGroupingContext?.turnId;
        const onSelectMessages = turnId && !isMiniChatSurface && (isPeekSurface ? Boolean(btwForward) : env.columnSessionId === sessionId)
            ? () => useMessageSelectionStore.getState().begin(sessionId, messageSelectionKey('answer', turnId)) : undefined;
        const contextPinned = env.pins.has(messageId);
        const createdAt = time?.created;
        const onToggleContextPin = !env.isVSCode && sessionId && createdAt ? async () => {
            if (pinPending) return;
            const version = generation;
            pinPending = true;
            paint();
            try {
                const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
                await setContextObligatoryMessage(sessionId, directory, { id: messageId, createdAt, role: 'assistant' }, !contextPinned);
                onNextFrame(env.focusInput);
            } catch (error) {
                console.error('[chat-message] failed to update context pin', error);
                toast.error(t('chat.messageBody.actions.contextPinFailed'));
            } finally {
                if (version === generation) { pinPending = false; paint(); }
            }
        } : undefined;
        const guests = sessionId && !isMiniChatSurface && !isPeekSurface ? env.guestActions : [];
        return { env, t, row, messageId, sessionId, turnId, copyable, footer, isMiniChatSurface, isPeekSurface, isReviewSessionView, canUseProjectPlanActions,
            isFooterTTSPlaying, assistantPlanText, transfer, image, onCopyLink, onCopyFooter, onSelectMessages, contextPinned, onToggleContextPin: isPeekSurface ? undefined : onToggleContextPin, guests, btwForward };
    }

    function menuElement(kind: MenuKind, anchor: HTMLButtonElement, close: (restore?: boolean) => void, values: NonNullable<ReturnType<typeof state>>, key?: MenuOpenKey) {
        const { env, t, sessionId, messageId, turnId, assistantPlanText, isMiniChatSurface, isPeekSurface, isReviewSessionView, canUseProjectPlanActions,
            isFooterTTSPlaying, copyable, transfer, image, onCopyFooter, onCopyLink, onSelectMessages, contextPinned, onToggleContextPin, guests, row, btwForward } = values;
        const dialog = (type: DialogKind) => {
            open(anchor, (dismiss) => assistantActionDialog(type, { sessionId, messageId, text: assistantPlanText, environment: env, close: dismiss }), { dialog: type });
        };
        return assistantActionOverlay(kind, anchor, close, key, {
            t, timestamp: input?.timestamp ?? null, guests,
            runGuest: (entry) => {
                const sessionTitle = useGlobalSessionsStore.getState().entityById.get(sessionId)?.title ?? null;
                const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
                const item = buildGuestMessageItem(entry.action.id, { sessionId, sessionTitle, directory }, input?.row.message ?? row.message);
                void runGuestAction(entry, item, t, undefined, env.chatScope);
            },
            canAsk: canUseProjectPlanActions && Boolean(turnId) && !isPeekSurface, canMultiRun: canUseProjectPlanActions && !isPeekSurface,
            ask: () => {
                const store = useGlobalSessionsStore.getState();
                const session = store.activeSessions.find(({ id }) => id === sessionId)
                    ?? store.entityById.get(sessionId);
                if (!session || !turnId) return;
                const identity = getMultiRunIdentity(session);
                if (identity) useUIStore.getState().setRunOverviewKey(identity.key);
                else dialog({ session, turnId });
            },
            multiRun: () => { if (assistantPlanText.trim()) openParallelComposer(`${MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT}\n\n${assistantPlanText}`); },
            actions: {
                assistantPlanText, canUseProjectPlanActions, contextPinPending: pinPending, contextPinned, currentProjectRef: env.sessionProjectRef,
                handleForkClick: () => { if (assistantPlanText.trim()) dialog('fork'); },
                handleForkFromHere: () => { if (sessionId) void useSessionUIStore.getState().forkAfterMessage(sessionId, messageId); },
                handleSaveAsPlanClick: () => { if (assistantPlanText.trim()) dialog('plan'); },
                hasCopyableText: copyable, imageExportTarget: env.imageExportTarget, isFooterTTSPlaying, isMiniChatSurface, isPeekSurface, isReviewSessionView,
                onCopyFooter, onCopyLink, onForwardToMain: btwForward && copyable && input?.forwardText ? () => { const text = input?.forwardText; if (text) btwForward.forward('assistant', text); } : undefined, onSelectMessages, onToggleContextPin,
                playFooterTTS: toggleReading, reviewTransferAction: transfer, shareTurnAsImage: image.shareTurnAsImage,
                showMessageTTSButtons: env.showTTS, stopFooterTTS: () => stopReadingUnderKey(messageId),
            },
        });
    }

    function openMenu(anchor: HTMLButtonElement, kind: MenuKind, key?: MenuOpenKey) {
        if (overlay?.anchor === anchor) { overlay.close(); return; }
        const values = state();
        if (values) open(anchor, (close) => menuElement(kind, anchor, close, values, key), { menu: kind, key });
    }

    async function copy(run: () => Promise<boolean>) {
        const version = generation;
        if (!await run() || version !== generation || !input?.copyable) return;
        cancelCopy?.();
        copied = true;
        cancelCopy = afterDelay(2000, () => { copied = false; paint(); });
        if (input.context.device.hasTouchInput) {
            cancelHint?.();
            copyHint = true;
            cancelHint = afterDelay(1800, () => { copyHint = false; paint(); });
        }
        paint();
    }

    function paint() {
        const values = state();
        if (!input || !values) return;
        const { t, env, copyable, footer, isMiniChatSurface, isPeekSurface, isReviewSessionView, isFooterTTSPlaying, onCopyFooter,
            onCopyLink, onSelectMessages, onToggleContextPin, contextPinned, transfer, image, guests, btwForward } = values;
        const more = t('chat.messageBody.actions.moreActions');
        const link = t('chat.messageBody.actions.copyLink');
        const branch = t('chat.messageBody.actions.branchMenu');
        const pin = t(contextPinned ? 'chat.messageBody.actions.unpinContext' : 'chat.messageBody.actions.pinContext');
        const stop = t('chat.messageBody.tts.stopSpeaking');
        const provider = t(VOICE_PROVIDER_LABEL_KEYS[env.voiceProvider]);
        const controls: Button[] = [];
        const lower = !copyable ? ' opacity-50' : '';
        if (input.sheet) controls.push({ id: 'sheet', icon: 'more', iconClass: 'h-3.5 w-3.5', label: more, menu: 'sheet' });
        else {
            if (!footer && onCopyLink) controls.push({ id: 'link', icon: 'link', label: link, tooltip: link, click: onCopyLink });
            controls.push({ id: 'copy', icon: copied ? 'check' : 'file-copy', iconClass: copied ? `${smallIcon} text-[color:var(--status-success)]` : smallIcon,
                className: lower ? `h-6 w-6 ${muted} bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring${lower}` : undefined,
                label: t('chat.messageBody.actions.copyMessageAria'), tooltip: t('chat.messageBody.actions.copyAnswer'), disabled: !copyable, hidden: !copyable,
                click: () => { void copy(footer ? onCopyFooter : copyMessage); } });
            if (footer) {
                if (btwForward && copyable && input?.forwardText) controls.push({ id: 'forward-to-main', icon: 'arrow-go-forward',
                    label: t('chat.btw.forwardToMain'), tooltip: t('chat.btw.forwardToMain'),
                    click: () => { const text = input?.forwardText; if (text) btwForward.forward('assistant', text); } });
                if (isFooterTTSPlaying) controls.push({ id: 'tts', icon: 'volume-up', iconClass: `${smallIcon} ${playingClass}`,
                    className: `h-6 w-6 ${playingClass} ${focusClass}`, label: stop, tooltip: stop, click: toggleReading });
                if (!isMiniChatSurface && !isReviewSessionView && !isPeekSurface) controls.push({ id: 'branch', icon: 'chat-forward', label: branch, tooltip: branch, menu: 'branch' });
                if (onToggleContextPin && copyable) controls.push({ id: 'pin', icon: contextPinned ? 'pushpin-2-fill' : 'pushpin-2', label: pin,
                    className: `h-6 w-6 bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring ${contextPinned ? 'text-[color:var(--status-info)]' : muted}`,
                    tooltip: pin, disabled: pinPending, pressed: contextPinned, click: () => { void onToggleContextPin(); } });
                if (onCopyLink || onSelectMessages || !isMiniChatSurface) {
                    controls.push({ id: 'more', icon: 'more', label: more, tooltip: more, menu: 'more' });
                }
            } else if (!isMiniChatSurface) {
                if (transfer) controls.push({ id: 'review', icon: reviewPending ? 'loader-4' : 'arrow-left-right', iconClass: reviewPending ? `${smallIcon} animate-spin` : smallIcon,
                    className: reviewPending ? `h-6 w-6 ${muted} bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring opacity-50` : undefined,
                    label: transfer.ariaLabel, tooltip: transfer.tooltip, disabled: reviewPending,
                    click: () => { void runPending('review', transfer.onClick); } });
                const imageLabel = t(imageExportActionKey(env.imageExportTarget));
                const imageIcon = env.imageExportTarget === 'clipboard' ? 'file-copy' : 'image-download';
                controls.push({ id: 'image', icon: imagePending ? 'loader-4' : imageIcon, iconClass: imagePending ? `${smallIcon} animate-spin` : smallIcon,
                    className: imagePending ? `h-6 w-6 ${muted} bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring opacity-50` : undefined,
                    label: imageLabel, tooltip: imagePending && env.imageExportTarget === 'file' ? t('chat.messageBody.actions.savingImage') : imageLabel, disabled: imagePending,
                    click: (button) => { void runPending('image', () => image.shareShownMessageAsImage(button.closest('[data-message-text-export-root]')?.querySelector<HTMLElement>('[data-message-text-export-source]'))); } });
                if (env.showTTS && copyable) controls.push({ id: 'tts', icon: 'volume-up', iconClass: isFooterTTSPlaying ? `${smallIcon} ${playingClass}` : smallIcon,
                    className: `h-6 w-6 ${focusClass} ${isFooterTTSPlaying ? playingClass : `${muted} hover:text-foreground`}`,
                    label: isFooterTTSPlaying ? stop : t('chat.messageBody.tts.readAloud'),
                    tooltip: isFooterTTSPlaying ? stop : t('chat.messageBody.tts.readAloudWithProvider', { provider }), click: toggleReading });
                if (guests.length) controls.push({ id: 'guests', icon: 'apps', iconClass: 'h-3.5 w-3.5', label: more, tooltip: more, menu: 'guests' });
                if (btwForward && copyable && input?.forwardText) controls.push({ id: 'forward-to-main', icon: 'arrow-go-forward',
                    label: t('chat.btw.forwardToMain'), tooltip: t('chat.btw.forwardToMain'),
                    click: () => { const text = input?.forwardText; if (text) btwForward.forward('assistant', text); } });
            }
        }
        const wanted = new Set(controls.map(({ id }) => id));
        for (const [id, entry] of buttons) if (!wanted.has(id)) {
            if (overlay?.anchor === entry.node) overlay.close(false);
            entry.listeners.abort();
            entry.node.remove();
            buttons.delete(id);
        }
        const nodes = controls.map(paintButton);
        if (input.sheet) {
            const button = nodes[0];
            if (button && button.parentNode !== input.parent) input.parent.append(button);
        } else syncChildren(input.parent, nodes);
    }

    async function runPending(kind: 'image' | 'review', run: () => void | Promise<void>) {
        const version = generation;
        if (kind === 'image') imagePending = true;
        else reviewPending = true;
        paint();
        try { await run(); } finally {
            if (version === generation) {
                if (kind === 'image') imagePending = false;
                else reviewPending = false;
                paint();
            }
        }
    }

    function dispose() {
        generation++;
        overlay?.close(false);
        cancelCopy?.();
        cancelHint?.();
        cancelFocus?.();
        if (readingToken && isCurrentReading(readingToken) && input) stopReadingUnderKey(input.row.message.info.id);
        readingToken = undefined;
        pinPending = imagePending = reviewPending = copied = copyHint = false;
        for (const { node, listeners } of buttons.values()) { listeners.abort(); node.remove(); }
        buttons.clear();
        input = undefined;
    }

    return {
        update(next: ActionInput) {
            const previous = input;
            if (previous && (previous.parent !== next.parent || previous.row.message.info.id !== next.row.message.info.id)) dispose();
            input = next;
            paint();
            if (overlay) {
                const values = state();
                if (!values) return;
                if (overlay.menu) overlay.handle.update(menuElement(overlay.menu, overlay.anchor, overlay.close, values, overlay.key));
                else if (overlay.dialog === 'plan' && !values.canUseProjectPlanActions) overlay.close();
                else if (overlay.dialog) overlay.handle.update(assistantActionDialog(overlay.dialog, {
                    sessionId: values.sessionId, messageId: values.messageId, text: values.assistantPlanText, environment: values.env, close: overlay.close,
                }));
            }
        },
        dispose,
    };
}
