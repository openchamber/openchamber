const TURN = 'data-transcript-turn';
const ANCHOR = 'data-anchor-turn';
const SPACER = 'data-turn-spacer';
const SEEN = 'data-last-turn-seen';
const TAIL = 'data-anchor-tail';
const TAILED = 'data-anchor-tailed';
export const OWN_ANSWER_TURN = 'data-own-answer-turn';
const MAX_HOPS = 64;
const TOP_GAP_PX = 12;
const ANSWER_PEEK_PX = 96;

const turnList = (scroller: HTMLElement): HTMLElement | null => {
    const list = scroller.firstElementChild?.children[1];
    return list instanceof HTMLElement ? list : null;
};

const lastGroup = (list: HTMLElement | null): HTMLElement | null => {
    const last = list?.lastElementChild;
    return last instanceof HTMLElement && last.hasAttribute(TURN) ? last : null;
};

export const lastTurnId = (scroller: HTMLElement): string | null => lastGroup(turnList(scroller))?.getAttribute(TURN) ?? null;

const clearSpacer = (group: HTMLElement): void => {
    if (!group.hasAttribute(SPACER)) return;
    group.removeAttribute(SPACER);
    group.style.minHeight = '';
};

const visibleHeight = (scroller: HTMLElement): number => {
    const footer = scroller.firstElementChild?.children[2];
    return scroller.clientHeight - (footer instanceof HTMLElement ? footer.offsetHeight : 0);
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

export const syncTurnAnchor = (scroller: HTMLElement, anchorLast: boolean): number | null => {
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
    if (!last || !anchor) {
        if (last) clearSpacer(last);
        return null;
    }
    const tail = list.hasAttribute(TAILED) ? anchor.querySelector(`:scope > [${TAIL}]`) : null;
    if (list.hasAttribute(TAILED) && !tail) list.removeAttribute(TAILED);
    const gap = tail || anchor.hasAttribute(OWN_ANSWER_TURN) ? ANSWER_PEEK_PX : TOP_GAP_PX;
    const anchorY = tail ? tail.getBoundingClientRect().bottom : anchor.getBoundingClientRect().top;
    const height = Math.max(0, Math.round(visibleHeight(scroller) - gap - (last.getBoundingClientRect().top - anchorY)));
    const value = height > 0 ? `${height}px` : '';
    if (last.style.minHeight !== value) last.style.minHeight = value;
    if (height > 0) last.setAttribute(SPACER, '');
    else last.removeAttribute(SPACER);
    return anchorY - scroller.getBoundingClientRect().top + scroller.scrollTop - gap;
};
