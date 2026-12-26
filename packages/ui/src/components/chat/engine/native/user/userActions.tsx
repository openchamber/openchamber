import { toast } from 'sonner';
import { buttonVariants } from '@/components/ui/button-variants';
import { copyTextToClipboard } from '@/lib/clipboard';
import { isVSCodeRuntime } from '@/lib/desktop';
import { buildGuestMessageItem } from '@/lib/guests/actions';
import { runGuestAction } from '@/lib/guests/run-action';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { isUnechoedOptimistic } from '@/sync/optimistic';
import { runPendingSteerAction, type PendingSteerAction } from '@/sync/pending-steer-actions';
import { setContextObligatoryMessage } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { rewindModesFor } from '../../../message/rewindModes';
import { formatTimestampForDisplay } from '../../../message/timeFormat';
import { el, iconElement, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import type { OverlayHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { UserActionOverlay, type UserAction } from './UserActionOverlay';
import type { UserMessageInput } from './userMessage';

const BUTTON_CLASS = 'h-6 w-6 text-muted-foreground bg-transparent hover:text-foreground hover:!bg-transparent active:!bg-transparent focus-visible:!bg-transparent focus-visible:ring-2 focus-visible:ring-ring';
const ROW_CLASS = 'flex items-center justify-end gap-1.5 [&_button]:!size-[1.625rem] [&_svg]:!size-[0.8125rem]';
const HOVER_CLASS = 'pointer-events-none opacity-0 transition-opacity duration-150 group-hover/message:pointer-events-auto group-hover/message:opacity-100 group-hover/user-actions:pointer-events-auto group-hover/user-actions:opacity-100 group-hover/user-shell:pointer-events-auto group-hover/user-shell:opacity-100 has-[[data-popup-open]]:pointer-events-auto has-[[data-popup-open]]:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100';

type ActionInput = {
    message: UserMessageInput['message'];
    text: string;
    forwardText: string;
    createdAt: number | null;
    pending: boolean;
    historyLocked: boolean;
    selectionKey: string | undefined;
};

const actionButton = () => el('button', cn(buttonVariants({ variant: 'ghost', size: 'icon', className: BUTTON_CLASS })), {
    type: 'button', 'data-slot': 'button', 'data-size': 'icon',
});

let nextTriggerId = 0;

export function createUserActions(shell: HTMLElement) {
    const block = el('div', undefined, { 'data-user-message-actions': '' });
    const row = el('div');
    block.append(row);
    const timestampNode = el('span', 'me-1 flex items-center gap-1 typography-meta tabular-nums text-muted-foreground');
    const timestampText = el('span');
    timestampNode.append(iconElement('time', 'h-3.5 w-3.5'), timestampText);
    const revert = actionButton();
    revert.append(iconElement('arrow-go-back', 'h-3 w-3'));
    const copy = actionButton();
    const forwardAction = actionButton();
    forwardAction.append(iconElement('arrow-go-forward', 'h-3 w-3'));
    const more = actionButton();
    const moreIcon = iconElement('more', 'h-3 w-3');
    more.append(moreIcon);

    let input: ActionInput;
    let context: NativeContext;
    let generation = 0;
    let timestamp: string | null = null;
    let sheet = false;
    let copied = false;
    let copyHint = false;
    let pinPending = false;
    let withdrawPending = false;
    let cancelCopied: (() => void) | undefined;
    let cancelHint: (() => void) | undefined;
    let overlay: OverlayHandle | undefined;
    let overlayAnchor: HTMLButtonElement | undefined;
    let stopPin: (() => void) | undefined;
    let initialItem: 'first' | 'last' | undefined;

    const syncCopy = () => {
        syncAttribute(copy, 'data-visible', copyHint || copied ? 'true' : undefined);
        if (copy.firstElementChild?.firstElementChild?.getAttribute('href') !== (copied ? '#oc-check' : '#oc-file-copy')) {
            copy.replaceChildren(copied ? iconElement('check', 'h-3 w-3 text-[color:var(--status-success)]') : iconElement('file-copy', 'h-3 w-3'));
        }
    };
    const copyText = async () => {
        const atStart = generation;
        if (!(await copyTextToClipboard(input.text)).ok) return false;
        if (atStart === generation) {
            copied = true;
            syncCopy();
            cancelCopied?.();
            cancelCopied = afterDelay(2000, () => { copied = false; syncCopy(); });
        }
        return true;
    };
    const rewind = (files: boolean) => {
        const { id, sessionID } = input.message.info;
        void useSessionUIStore.getState().revertToMessage(sessionID, id, { files }).catch(() => undefined);
    };
    const rewindActions = (): UserAction[] => {
        return rewindModesFor(context.conversationOnlyRewind).map(({ label, files }) => ({
            id: label, label: context.i18n.t(label), icon: 'arrow-go-back', run: () => {
                rewind(files);
            }, disabled: context.conversationOnlyRewind === undefined,
        }));
    };
    const close = (restoreFocus: boolean) => {
        const anchor = overlayAnchor;
        if (!overlay || !anchor) return;
        const handle = overlay;
        overlay = undefined;
        overlayAnchor = undefined;
        handle.close();
        stopPin?.();
        stopPin = undefined;
        syncAttribute(anchor, 'data-popup-open', undefined);
        syncAttribute(anchor, 'aria-expanded', anchor === more && sheet ? undefined : 'false');
        syncAttribute(anchor, 'aria-controls', undefined);
        syncAttribute(anchor, 'id', undefined);
        if (restoreFocus && anchor.isConnected) anchor.focus();
    };

    const isPeek = () => context.user?.surface === 'peek';
    const guestActions = () => input.message.info.sessionID && !isPeek() ? context.user?.guestActions ?? [] : [];
    const canFork = () => !input.historyLocked && context.user?.surface !== 'mini-chat' && !isPeek();
    const canPin = () => !input.historyLocked && !isPeek() && !isVSCodeRuntime() && Boolean(input.createdAt);
    const canWithdraw = () => input.pending && !isUnechoedOptimistic(input.message.info) && context.user?.surface !== 'mini-chat' && !isPeek();
    const canForward = () => isPeek() && Boolean(context.user?.btwForward) && Boolean(input.forwardText) && !input.pending && !input.historyLocked;
    const menuAvailable = () => Boolean(input.text || canFork() || canWithdraw() || guestActions().length);

    const drawOverlay = () => {
        const { t } = context.i18n;
        const { message, text, createdAt, selectionKey } = input;
        const { id, sessionID } = message.info;
        const actions: UserAction[] = [];
        if (canWithdraw()) {
            const steerAction = (action: PendingSteerAction) => () => {
                if (withdrawPending) return;
                const atStart = generation;
                withdrawPending = true;
                void runPendingSteerAction(action, { sessionId: sessionID, messageId: id, composerTarget: context.user?.composerTarget ?? null }, t)
                    .finally(() => { if (atStart === generation) withdrawPending = false; });
            };
            actions.push(
                { id: 'steer-edit', label: t('chat.pendingSteer.action.edit'), icon: 'edit', disabled: withdrawPending, run: steerAction('edit') },
                { id: 'steer-queue', label: t('chat.pendingSteer.action.sendAfterReply'), icon: 'time', disabled: withdrawPending, run: steerAction('queue') },
                { id: 'steer-delete', label: t('chat.pendingSteer.action.delete'), icon: 'delete-bin', disabled: withdrawPending, run: steerAction('delete') },
            );
        }
        if (text) {
            if (sheet) actions.push({ id: 'copy', label: t('chat.messageBody.actions.copyMessage'), icon: 'file-copy', run: () => {
                void copyText().then((ok) => { if (ok) toast.success(t('chat.messageBody.toast.copied')); });
            } });
            actions.push({ id: 'save-as-snippet', label: t('snippets.quickCreate.action'), icon: 'hashtag',
                run: () => useSnippetsStore.getState().openQuickCreate({
                    content: text,
                    directory: useSessionUIStore.getState().getDirectoryForSession(sessionID) ?? context.directory ?? undefined,
                }) });
            if (selectionKey && (!isPeek() || context.user?.btwForward)) actions.push({ id: 'select-messages', label: t('chat.messageSelection.action'), icon: 'checkbox-multiple',
                run: () => useMessageSelectionStore.getState().begin(sessionID, selectionKey) });
            if (createdAt && canPin()) {
                const pinned = context.user?.isPinned(sessionID, id);
                actions.push({ id: 'pin-context', label: t(pinned ? 'chat.messageBody.actions.unpinContext' : 'chat.messageBody.actions.pinContext'),
                    icon: pinned ? 'pushpin-2-fill' : 'pushpin-2', disabled: pinPending, run: async () => {
                        if (!sessionID || pinPending) return;
                        const atStart = generation;
                        const focusInput = context.user?.focusInput;
                        pinPending = true;
                        refreshMenu();
                        try {
                            const directory = useSessionUIStore.getState().getDirectoryForSession(sessionID);
                            await setContextObligatoryMessage(sessionID, directory, { id, createdAt, role: 'user' }, !pinned);
                            if (focusInput) onNextFrame(focusInput);
                        } catch (error) {
                            console.error('[chat-message] failed to update context pin', error);
                            toast.error(t('chat.messageBody.actions.contextPinFailed'));
                        } finally {
                            if (atStart === generation) {
                                pinPending = false;
                                refreshMenu();
                            }
                        }
                    } });
            }
        }
        if (sheet && canForward()) {
            actions.push({ id: 'forward-to-main', label: t('chat.btw.forwardToMain'), icon: 'arrow-go-forward', run: () => context.user?.btwForward?.forward('user', input.forwardText) });
        }
        if (canFork()) actions.push({ id: 'fork', label: t('chat.messageBody.actions.fork'), icon: 'git-branch', run: () => {
            if (id && sessionID) void useSessionUIStore.getState().forkFromMessage(sessionID, id);
        } });
        if (sheet && !input.historyLocked && !isPeek()) actions.push(...rewindActions());
        for (const entry of guestActions()) actions.push({ id: `guest:${entry.guest.id}:${entry.action.id}`, label: entry.action.label, icon: entry, run: () => {
            const sessionTitle = useGlobalSessionsStore.getState().entityById.get(sessionID)?.title ?? null;
            const directory = useSessionUIStore.getState().getDirectoryForSession(sessionID);
            void runGuestAction(entry, buildGuestMessageItem(entry.action.id, { sessionId: sessionID, sessionTitle, directory }, message), t, undefined, context.user?.chatScope);
        } });
        return <UserActionOverlay anchor={more} sheet={sheet} title={t('chat.messageBody.actions.moreActions')}
            timestamp={timestamp} actions={actions} close={close} initialItem={initialItem} />;
    };

    function refreshMenu() {
        if (overlayAnchor === more) overlay?.update(drawOverlay());
        if (overlayAnchor === revert) overlay?.update(drawRewindMenu());
    }

    const drawRewindMenu = () => <UserActionOverlay anchor={revert} sheet={false}
        title={context.i18n.t('chat.messageBody.actions.revert')} timestamp={null}
        actions={rewindActions()} close={close} initialItem={initialItem} />;

    const open = (anchor: HTMLButtonElement, item?: 'first' | 'last') => {
        if (!anchor.isConnected || !context.overlays) return;
        if (overlayAnchor === anchor) { close(true); return; }
        close(false);
        initialItem = item;
        if (!sheet) anchor.id = `oc-user-actions-${++nextTriggerId}`;
        syncAttribute(anchor, 'data-popup-open', sheet ? undefined : '');
        syncAttribute(anchor, 'aria-expanded', sheet ? undefined : 'true');
        syncAttribute(anchor, 'aria-controls', sheet ? undefined : `${anchor.id}-menu`);
        overlayAnchor = anchor;
        overlay = context.overlays.open(anchor, anchor === revert ? drawRewindMenu() : drawOverlay());
        if (anchor === more && canPin() && input.text && !isPeek()) {
            const { sessionID, id } = input.message.info;
            stopPin = context.user?.watchPin(sessionID, id, refreshMenu);
        }
    };
    const stopPointer = (event: PointerEvent) => event.stopPropagation();
    const onRevert = (event: MouseEvent) => {
        event.stopPropagation();
        if (context.conversationOnlyRewind === undefined) return;
        if (!context.conversationOnlyRewind) { rewind(true); return; }
        open(revert, event.detail === 0 ? 'first' : undefined);
    };
    const onCopy = (event: MouseEvent) => {
        event.stopPropagation();
        event.preventDefault();
        void copyText();
        if (!context.device.hasTouchInput) return;
        copyHint = true;
        syncCopy();
        cancelHint?.();
        cancelHint = afterDelay(1800, () => { copyHint = false; syncCopy(); });
    };
    const onCopyFocus = () => { copyHint = true; syncCopy(); };
    const onCopyBlur = () => { if (!copied) { copyHint = false; syncCopy(); } };
    const onForward = (event: MouseEvent) => {
        event.stopPropagation();
        context.user?.btwForward?.forward('user', input.forwardText);
    };
    const onMore = (event: MouseEvent) => {
        event.stopPropagation();
        open(more, !sheet && event.detail === 0 ? 'first' : undefined);
    };
    const onMenuKey = (event: KeyboardEvent) => {
        const anchor = event.currentTarget === revert ? revert : more;
        if (sheet || (anchor === revert && !context.conversationOnlyRewind) || overlayAnchor === anchor
            || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
        event.preventDefault();
        open(anchor, event.key === 'ArrowDown' ? 'first' : 'last');
    };
    const buttons = [revert, copy, forwardAction, more];
    const bind = (active: boolean) => {
        for (const button of buttons) button.onpointerdown = active ? stopPointer : null;
        revert.onclick = active ? onRevert : null;
        copy.onclick = active ? onCopy : null;
        forwardAction.onclick = active ? onForward : null;
        copy.onfocus = active ? onCopyFocus : null;
        copy.onblur = active ? onCopyBlur : null;
        more.onclick = active ? onMore : null;
        more.onkeydown = revert.onkeydown = active ? onMenuKey : null;
    };

    return {
        update(value: ActionInput, next: NativeContext) {
            const prev = input;
            const old = context;
            const wasSheet = sheet;
            input = value;
            context = next;
            const { isMobile, isTablet } = next.device;
            sheet = isMobile || isTablet;
            if (wasSheet !== sheet || value.message.info.id !== prev?.message.info.id
                || value.message.info.sessionID !== prev?.message.info.sessionID) close(false);
            if (overlayAnchor === revert && !next.conversationOnlyRewind) close(false);
            const surface = next.user?.surface;
            const hasActions = value.text || (surface !== 'peek' && (!value.historyLocked || canWithdraw() || guestActions().length));
            if (!hasActions) {
                close(false);
                block.remove();
                return;
            }
            const { t, locale } = next.i18n;
            if (value.createdAt !== prev?.createdAt || value.pending !== prev?.pending || locale !== old?.i18n.locale
                || next.settings?.timeFormatPreference !== old?.settings?.timeFormatPreference) {
                timestamp = !value.pending && value.createdAt && value.createdAt > 0 ? formatTimestampForDisplay(value.createdAt, next.settings?.timeFormatPreference ?? 'auto') || null : null;
            }
            if (!sheet && timestamp) {
                syncAttribute(timestampNode, 'aria-label', t('contextTooltips.chat.messageTime', { time: timestamp }));
                syncText(timestampText, timestamp);
            }
            syncClass(block, `group/user-actions flex items-start justify-end ${isMobile ? 'h-11 pt-0 in-data-[turn-sticky-header]:h-9' : 'h-8 pt-2'}`);
            syncClass(row, `${ROW_CLASS} ${sheet ? 'pointer-events-auto opacity-100' : HOVER_CLASS}`);
            syncAttribute(revert, 'aria-label', t('chat.messageBody.actions.revertAria'));
            syncAttribute(revert, 'disabled', next.conversationOnlyRewind === undefined ? '' : undefined);
            syncAttribute(revert, 'aria-haspopup', next.conversationOnlyRewind ? 'menu' : undefined);
            syncAttribute(revert, 'aria-expanded', next.conversationOnlyRewind ? String(overlayAnchor === revert) : undefined);
            syncAttribute(revert, 'data-row-tooltip', t('chat.messageBody.actions.revert'));
            syncAttribute(copy, 'aria-label', t('chat.messageBody.actions.copyMessageAria'));
            syncAttribute(copy, 'data-row-tooltip', t('chat.messageBody.actions.copyMessage'));
            syncAttribute(forwardAction, 'aria-label', t('chat.btw.forwardToMain'));
            syncAttribute(forwardAction, 'data-row-tooltip', t('chat.btw.forwardToMain'));
            syncAttribute(more, 'aria-label', t('chat.messageBody.actions.moreActions'));
            syncAttribute(more, 'data-row-tooltip', sheet ? undefined : t('chat.messageBody.actions.moreActions'));
            syncAttribute(more, 'aria-haspopup', sheet ? undefined : 'menu');
            syncAttribute(more, 'aria-expanded', sheet ? undefined : String(overlayAnchor === more));
            syncAttribute(more, 'tabindex', sheet ? undefined : '0');
            syncAttribute(more, 'data-slot', sheet ? 'button' : undefined);
            syncAttribute(revert, 'data-slot', undefined);
            syncAttribute(copy, 'data-slot', undefined);
            syncAttribute(forwardAction, 'data-slot', undefined);
            syncAttribute(moreIcon, 'class', `remixicon ${sheet ? 'h-3.5 w-3.5' : 'h-3 w-3'}`);
            if (!value.text && copyHint) { cancelHint?.(); copyHint = false; }
            syncCopy();
            syncChildren(row, sheet ? [more] : [
                ...(timestamp ? [timestampNode] : []), ...(!value.historyLocked && !isPeek() ? [revert] : []),
                ...(canForward() ? [forwardAction] : []), ...(value.text ? [copy] : []), ...(menuAvailable() ? [more] : []),
            ]);
            if (!block.parentElement) { bind(true); shell.append(block); }
            if (overlay) {
                if (overlayAnchor?.parentElement !== row) close(false);
                else if (value.message.info !== prev?.message.info || value.message.parts !== prev?.message.parts || value.text !== prev?.text
                    || value.historyLocked !== prev?.historyLocked || value.selectionKey !== prev?.selectionKey || value.createdAt !== prev?.createdAt
                    || (sheet && (value.pending !== prev?.pending || next.settings?.timeFormatPreference !== old?.settings?.timeFormatPreference))
                    || t !== old?.i18n.t || surface !== old?.user?.surface || next.user?.guestActions !== old?.user?.guestActions
                    || next.user?.btwForward !== old?.user?.btwForward || next.conversationOnlyRewind !== old?.conversationOnlyRewind) refreshMenu();
            }
        },
        dispose() {
            generation++;
            close(false);
            cancelCopied?.();
            cancelHint?.();
            copied = copyHint = pinPending = withdrawPending = false;
            bind(false);
            block.remove();
        },
    };
}
