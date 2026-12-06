import { isDesktopShell } from '@/lib/desktop';
import { adoptMobileKeyboardReader } from '@/lib/mobileKeyboardInsets';

const TURN = 'data-transcript-turn';
const ANCHOR = 'data-anchor-turn';
const SPACER = 'data-turn-spacer';
const SEEN = 'data-last-turn-seen';
const TAIL = 'data-anchor-tail';
const TAILED = 'data-anchor-tailed';
const HELD = 'data-anchor-held';
export const OWN_ANSWER_TURN = 'data-own-answer-turn';
const MAX_HOPS = 64;
const TOP_GAP_PX = 12;
const ANSWER_PEEK_PX = 96;
const SLIDE_MS = 280;
const SLIDE_MAX_PX = 240;
const SLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const REMEMBERED_TURN_LIMIT = 100;

const turnList = (scroller: HTMLElement): HTMLElement | null => {
    const list = scroller.firstElementChild?.children[1];
    return list instanceof HTMLElement ? list : null;
};

const lastGroup = (list: HTMLElement | null): HTMLElement | null => {
    let node = list?.lastElementChild ?? null;
    for (let hops = 0; node && hops < MAX_HOPS; hops += 1, node = node.previousElementSibling) {
        if (node instanceof HTMLElement && node.hasAttribute(TURN)) return node;
    }
    return null;
};

export const lastTurnId = (scroller: HTMLElement): string | null => lastGroup(turnList(scroller))?.getAttribute(TURN) ?? null;

type TurnAnchorSnapshot = {
    turnId: string | null;
    lastTurnId: string;
    tailRowKey: string | null;
    followNewPrompt: boolean;
    held: boolean;
};

const captureTurnAnchor = (scroller: HTMLElement, followNewPrompt: boolean): TurnAnchorSnapshot | null => {
    const list = turnList(scroller);
    const lastId = lastTurnId(scroller);
    if (!list || !lastId) return null;
    const turnId = list.getAttribute(ANCHOR);
    if (!turnId && !followNewPrompt) return null;
    const tailRowKey = list.querySelector(`[${TAIL}]`)?.firstElementChild?.getAttribute('data-list-row') ?? null;
    return { turnId, lastTurnId: lastId, tailRowKey, followNewPrompt, held: list.hasAttribute(HELD) };
};

const restoreTurnAnchor = (scroller: HTMLElement, snapshot: TurnAnchorSnapshot): void => {
    const list = turnList(scroller);
    if (!list || list.hasAttribute(ANCHOR)) return;
    if (lastTurnId(scroller) !== snapshot.lastTurnId) {
        if (!followsTurn(scroller, snapshot.lastTurnId)) return;
        if (lastTurnHasPrompt(scroller) || lastGroup(list)?.hasAttribute(OWN_ANSWER_TURN)) {
            if (snapshot.followNewPrompt) syncTurnAnchor(scroller, true);
            return;
        }
    }
    if (!snapshot.turnId) return;
    const group = list.querySelector<HTMLElement>(`:scope > [${TURN}="${CSS.escape(snapshot.turnId)}"]`);
    if (!group) return;
    list.setAttribute(ANCHOR, snapshot.turnId);
    list.toggleAttribute(HELD, snapshot.held);
    if (snapshot.tailRowKey !== null) {
        const tail = Array.from(group.children).find((row) => row.firstElementChild?.getAttribute('data-list-row') === snapshot.tailRowKey);
        if (tail) {
            tail.setAttribute(TAIL, '');
            list.setAttribute(TAILED, '');
        }
    }
    syncTurnAnchor(scroller, false);
};

export const createTurnAnchorMemory = () => {
    const turns = new Map<string, TurnAnchorSnapshot>();
    return {
        capture(sessionKey: string, scroller: HTMLElement, followNewPrompt = false) {
            if (!isDesktopShell() || scroller.clientHeight === 0) return;
            const anchor = captureTurnAnchor(scroller, followNewPrompt);
            turns.delete(sessionKey);
            if (!anchor) return;
            turns.set(sessionKey, anchor);
            if (turns.size > REMEMBERED_TURN_LIMIT) {
                const oldest = turns.keys().next().value;
                if (oldest !== undefined) turns.delete(oldest);
            }
        },
        restore(sessionKey: string, sessionId: string | null, scroller: HTMLElement) {
            const anchor = turns.get(sessionKey);
            if (!anchor || !sessionId) return;
            if (anchor.tailRowKey !== null && hasFailedAnswer(sessionId)) {
                turns.delete(sessionKey);
                return;
            }
            restoreTurnAnchor(scroller, anchor);
        },
        fail(sessionKey: string | null, sessionId: string, scroller: HTMLElement) {
            const anchor = sessionKey ? turns.get(sessionKey) : undefined;
            if (sessionKey && anchor && anchor.tailRowKey !== null) turns.delete(sessionKey);
            dropTailAnchor(scroller, sessionId);
        },
    };
};

const clearSpacer = (group: HTMLElement): void => {
    if (!group.hasAttribute(SPACER)) return;
    group.removeAttribute(SPACER);
    group.style.minHeight = '';
    group.style.removeProperty(KEYBOARD_INSET_VAR);
};

const TAIL_RESERVE = 'data-tail-reserve';
const TAIL_RESERVE_VAR = '--chat-tail-reserve';
const KEYBOARD_INSET_VAR = '--oc-kb-scroll-inset';
const KEYBOARD_SHELL = '.oc-mobile-app-shell';

const tailRoom = (scroller: HTMLElement) => {
    const footer = scroller.firstElementChild?.children[2];
    const reserve = footer?.querySelector<HTMLElement>(`[${TAIL_RESERVE}]`)?.offsetHeight ?? null;
    const taken = footer instanceof HTMLElement ? footer.offsetHeight : 0;
    return { fixed: scroller.clientHeight - taken + (reserve ?? 0), reserve };
};

type OwnTurnPhase = 'answered' | 'failed';
const ownTurnListeners = new Set<(sessionId: string, phase: OwnTurnPhase) => void>();

const failedAnswers = new Set<string>();

export const announceOwnTurn = (sessionId: string, phase: OwnTurnPhase): void => {
    if (phase === 'failed') failedAnswers.add(sessionId);
    else failedAnswers.delete(sessionId);
    for (const listener of ownTurnListeners) listener(sessionId, phase);
};

export const hasFailedAnswer = (sessionId: string): boolean => failedAnswers.has(sessionId);

const POINTER_WINDOW_MS = 1000;
let pointed: { scroller: HTMLElement; at: number } | null = null;

export const notePointer = (scroller: HTMLElement): void => {
    pointed = { scroller, at: performance.now() };
};

export const answeredIn = (scroller: HTMLElement): boolean => {
    if (pointed && pointed.scroller.isConnected && performance.now() - pointed.at < POINTER_WINDOW_MS) return pointed.scroller === scroller;
    const transcript = document.activeElement?.closest('[data-transcript]');
    return !transcript || scroller.contains(transcript) || transcript.contains(scroller);
};

export const lastTurnHasPrompt = (scroller: HTMLElement): boolean => (
    lastGroup(turnList(scroller))?.querySelector('[data-turn-id] [data-user-message-bubble]') != null
);

export const onOwnTurn = (listener: (sessionId: string, phase: OwnTurnPhase) => void): (() => void) => {
    ownTurnListeners.add(listener);
    return () => { ownTurnListeners.delete(listener); };
};

export const anchorAfterLastContent = (scroller: HTMLElement): number | null => {
    const list = turnList(scroller);
    const last = lastGroup(list);
    const tail = last?.lastElementChild;
    if (!list || !last || !tail) return null;
    list.querySelector(`[${TAIL}]`)?.removeAttribute(TAIL);
    tail.setAttribute(TAIL, '');
    list.setAttribute(ANCHOR, last.getAttribute(TURN) ?? '');
    list.setAttribute(TAILED, '');
    return syncTurnAnchor(scroller, false);
};

export const dropTailAnchor = (scroller: HTMLElement, sessionId: string): void => {
    failedAnswers.delete(sessionId);
    const list = turnList(scroller);
    if (!list?.hasAttribute(TAILED)) return;
    list.querySelector(`[${TAIL}]`)?.removeAttribute(TAIL);
    list.removeAttribute(TAILED);
    list.removeAttribute(ANCHOR);
    syncTurnAnchor(scroller, false);
};

export const followsTurn = (scroller: HTMLElement, earlierTurnId: string | null): boolean => {
    const last = lastGroup(turnList(scroller));
    if (!last || last.getAttribute(TURN) === earlierTurnId) return false;
    if (earlierTurnId === null) return true;
    let node = last.previousElementSibling;
    for (let hops = 0; node && hops < MAX_HOPS; hops += 1, node = node.previousElementSibling) {
        if (node.getAttribute(TURN) === earlierTurnId) return true;
    }
    return false;
};

export const takeNewPromptTurn = (scroller: HTMLElement): boolean => {
    const list = turnList(scroller);
    const last = lastGroup(list);
    const id = last?.getAttribute(TURN) ?? null;
    if (!list || !last || id === null) return false;
    const seen = list.getAttribute(SEEN);
    if (seen === id) return false;
    list.setAttribute(SEEN, id);
    return seen !== null && followsTurn(scroller, seen) && (last.hasAttribute(OWN_ANSWER_TURN) || last.querySelector('[data-turn-id] [data-user-message-bubble]') !== null);
};

const slides = new WeakMap<HTMLElement, Animation>();

const anchorLine = (list: HTMLElement, anchor: HTMLElement) => {
    const tail = list.hasAttribute(TAILED) ? anchor.querySelector(`:scope > [${TAIL}]`) : null;
    return {
        y: tail ? tail.getBoundingClientRect().bottom : anchor.getBoundingClientRect().top,
        gap: tail || anchor.hasAttribute(OWN_ANSWER_TURN) ? ANSWER_PEEK_PX : TOP_GAP_PX,
    };
};

export const syncTurnAnchor = (scroller: HTMLElement, anchorLast: boolean, keepReaderEnd = false, holdRoom = false): number | null => {
    const list = turnList(scroller);
    if (!list) return null;
    const last = lastGroup(list);
    if (anchorLast && last) {
        list.setAttribute(ANCHOR, last.getAttribute(TURN) ?? '');
        list.querySelector(`[${TAIL}]`)?.removeAttribute(TAIL);
        list.removeAttribute(TAILED);
    }
    const anchorId = list.getAttribute(ANCHOR);
    let anchor: HTMLElement | null = null;
    let node = list.lastElementChild;
    for (let hops = 0; node && hops < MAX_HOPS; hops += 1, node = node.previousElementSibling) {
        if (!(node instanceof HTMLElement)) continue;
        if (node !== last) clearSpacer(node);
        if (!anchor && anchorId !== null && node.getAttribute(TURN) === anchorId) anchor = node;
    }
    if (!last) return null;
    const scrollerTop = scroller.getBoundingClientRect().top;
    const { fixed, reserve } = tailRoom(scroller);
    const lastRect = last.getBoundingClientRect();
    const lastTop = lastRect.top + (list.getBoundingClientRect().bottom - lastRect.bottom);
    const readerRoom = holdRoom ? Number(last.getAttribute(SPACER)) || 0 : Math.floor(fixed - (lastTop - scrollerTop));
    let room = keepReaderEnd && slides.get(scroller)?.playState !== 'running' ? readerRoom : 0;
    let anchorTop: number | null = null;
    if (anchor) {
        if (list.hasAttribute(TAILED) && !anchor.querySelector(`:scope > [${TAIL}]`)) list.removeAttribute(TAILED);
        const { y, gap } = anchorLine(list, anchor);
        room = Math.max(room, Math.round(fixed - gap - (lastTop - y)));
        anchorTop = y - scrollerTop + scroller.scrollTop - gap;
    }
    const height = Math.max(0, room - (reserve ?? 0));
    const full = reserve === null ? `${height}px` : `calc(${room}px - var(${TAIL_RESERVE_VAR}, ${reserve}px))`;
    const value = height <= 0 ? '' : scroller.closest(KEYBOARD_SHELL) ? `max(0px, ${full} - var(${KEYBOARD_INSET_VAR}, 0px))` : full;
    if (last.style.minHeight !== value) last.style.minHeight = value;
    if (height > 0) {
        last.setAttribute(SPACER, String(room));
        adoptMobileKeyboardReader(last, KEYBOARD_INSET_VAR);
    } else {
        clearSpacer(last);
    }
    return anchorTop;
};

export const spacerGrowthAfterKeyboard = (scroller: HTMLElement, inset: number, reserveShrink: number): number => {
    const last = lastGroup(turnList(scroller));
    const room = Number(last?.getAttribute(SPACER) ?? Number.NaN);
    if (!last || !Number.isFinite(room)) return 0;
    const top = last.getBoundingClientRect().top;
    const content = (last.lastElementChild?.getBoundingClientRect().bottom ?? top) - top;
    const reserve = tailRoom(scroller).reserve ?? 0;
    const height = (minHeight: number) => Math.max(content, minHeight, 0);
    return height(room - reserve + reserveShrink) - height(room - reserve - inset);
};

const turnAnchorTop = (scroller: HTMLElement): number | null => {
    const list = turnList(scroller);
    const anchorId = list?.getAttribute(ANCHOR) ?? null;
    if (!list || anchorId === null) return null;
    let node = list.lastElementChild;
    for (let hops = 0; node && hops < MAX_HOPS; hops += 1, node = node.previousElementSibling) {
        if (!(node instanceof HTMLElement) || node.getAttribute(TURN) !== anchorId) continue;
        const { y, gap } = anchorLine(list, node);
        return y - scroller.getBoundingClientRect().top + scroller.scrollTop - gap;
    }
    return null;
};

export const markHeldAnchor = (scroller: HTMLElement, following: boolean): void => {
    const list = turnList(scroller);
    if (!list || scroller.clientHeight === 0) return;
    const anchorTop = following ? turnAnchorTop(scroller) : null;
    list.toggleAttribute(HELD, anchorTop !== null && scroller.scrollHeight - scroller.clientHeight - anchorTop <= 1);
};

export const takeHeldAnchor = (scroller: HTMLElement): number | null => {
    const list = turnList(scroller);
    if (!list?.hasAttribute(HELD)) return null;
    list.removeAttribute(HELD);
    return syncTurnAnchor(scroller, false);
};

export const stopJumpSlide = (scroller: HTMLElement): void => {
    slides.get(scroller)?.cancel();
    slides.delete(scroller);
};

export const holdAnchoredEnd = (scroller: HTMLElement): void => {
    if (slides.get(scroller)?.playState === 'running') return;
    const anchorTop = turnAnchorTop(scroller);
    const end = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (anchorTop === null || end - anchorTop > 1 || end - scroller.scrollTop <= 1) return;
    scroller.scrollTop = end;
};

export const jumpTo = (scroller: HTMLElement, top: number, slide: boolean, onSettled: () => void): void => {
    stopJumpSlide(scroller);
    const before = scroller.scrollTop;
    scroller.scrollTop = top;
    const delta = scroller.scrollTop - before;
    const list = turnList(scroller);
    if (!slide || !list || Math.abs(delta) < 1) return;
    const from = Math.sign(delta) * Math.min(Math.abs(delta), SLIDE_MAX_PX, scroller.clientHeight / 3);
    const animation = list.animate(
        [{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }],
        { duration: SLIDE_MS, easing: SLIDE_EASING },
    );
    slides.set(scroller, animation);
    animation.addEventListener('finish', onSettled, { once: true });
};
