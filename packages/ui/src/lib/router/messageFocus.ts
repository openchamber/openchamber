
import type { OpenSessionPlacement } from '@openchamber/sdk';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const MESSAGE_FOCUS_TTL_MS = 60_000;

const LINK_IDENTIFIER_RE = /^[A-Za-z0-9_-]{1,128}$/;

export const isLinkIdentifier = (value: string): boolean => LINK_IDENTIFIER_RE.test(value);

type FocusTarget =
    | { readonly source: 'link'; readonly messageId: string; readonly showHidden: boolean }
    | { readonly source: 'guest'; readonly placement: OpenSessionPlacement; readonly messageId: string | null; readonly isCurrentRuntime: () => boolean };

export type MessageFocusRequest = FocusTarget & {
    readonly sessionId: string;
    readonly serial: number;
    readonly requestedAt: number;
};

let pending: MessageFocusRequest | null = null;
let nextSerial = 1;
const listeners = new Set<() => void>();

let shownSerial = 0;
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
const statusListeners = new Set<() => void>();
const notifyStatus = () => {
    for (const listener of statusListeners) listener();
};

const requestFocus = (sessionId: string, target: FocusTarget): void => {
    const request = { ...target, sessionId, serial: nextSerial++, requestedAt: Date.now() };
    pending = request;
    if (expiryTimer !== null) clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => {
        expiryTimer = null;
        if (pending?.serial === request.serial) pending = null;
        notifyStatus();
    }, MESSAGE_FOCUS_TTL_MS + 1);
    for (const listener of listeners) listener();
    notifyStatus();
};

export const requestMessageFocus = (sessionId: string, messageId: string, showHidden = false): void => {
    if (!isLinkIdentifier(sessionId) || !isLinkIdentifier(messageId)) return;
    requestFocus(sessionId, { source: 'link', messageId, showHidden });
};

export const requestGuestSessionFocus = (sessionId: string, messageId?: string, placement: OpenSessionPlacement = 'main'): void => {
    requestFocus(sessionId, {
        source: 'guest',
        placement,
        messageId: messageId && isLinkIdentifier(messageId) ? messageId : null,
        isCurrentRuntime: captureRuntimeInstance(),
    });
};

const isForOtherChat = (request: MessageFocusRequest, pinned: boolean): boolean => (
    request.source === 'guest' && (request.placement === 'side') !== pinned
);

export const peekMessageFocus = (sessionId: string | null, pinned = false): MessageFocusRequest | null => {
    const request = pending;
    if (!request || !sessionId || request.sessionId !== sessionId) return null;
    if (isForOtherChat(request, pinned)) return null;
    if (Date.now() - request.requestedAt > MESSAGE_FOCUS_TTL_MS || (request.source === 'guest' && !request.isCurrentRuntime())) {
        pending = null;
        return null;
    }
    return request;
};

export const settleMessageFocus = (request: MessageFocusRequest): void => {
    if (pending?.serial !== request.serial) return;
    pending = null;
    notifyStatus();
};

export const releaseMessageFocusOutside = (sessionId: string | null, pinned = false): void => {
    if (!pending || pending.sessionId === sessionId || isForOtherChat(pending, pinned)) return;
    pending = null;
    notifyStatus();
};

export const markMessageFocusShown = (request: MessageFocusRequest): void => {
    if (shownSerial === request.serial) return;
    shownSerial = request.serial;
    notifyStatus();
};

export const readMessageFocusInFlight = (sessionId: string | null): string | null => {
    const request = peekMessageFocus(sessionId);
    return request && request.serial !== shownSerial ? request.messageId : null;
};

export const subscribeMessageFocusStatus = (listener: () => void): (() => void) => {
    statusListeners.add(listener);
    return () => {
        statusListeners.delete(listener);
    };
};

export const subscribeMessageFocus = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
