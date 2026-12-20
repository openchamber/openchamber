import { z } from 'zod';
import { isElectronShell } from '@/lib/desktop';
import { captureMessageViewportAnchor, type MessageViewportAnchor } from './messageViewportAnchor';

const SESSION_SCROLL_MEMORY_LIMIT = 100;
const STORAGE_KEY = 'openchamber:desktop-session-scroll.v1';
const positions = new Map<string, MessageViewportAnchor>();
const savedPositions = z.array(z.tuple([
    z.string(),
    z.object({ messageId: z.string(), offsetTop: z.number(), slice: z.string().optional() }),
])).max(SESSION_SCROLL_MEMORY_LIMIT);

export function captureScrollOnStorageFlush(capture: () => void): () => void {
    const event = 'openchamber:flush-persisted-state';
    window.addEventListener(event, capture);
    return () => window.removeEventListener(event, capture);
}

export const canRestoreDesktopScrollFromFullHistory = isElectronShell;

function readDesktopPositions(): Map<string, MessageViewportAnchor> | null {
    if (!isElectronShell()) return null;
    try {
        const records = savedPositions.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'));
        return new Map(records.success ? records.data : []);
    } catch {
        return null;
    }
}

export const readSessionScrollPosition = (sessionKey: string): MessageViewportAnchor | null => {
    return (readDesktopPositions() ?? positions).get(sessionKey) ?? null;
};

export const rememberSessionScrollPosition = (sessionKey: string, anchor: MessageViewportAnchor | null): void => {
    const desktopPositions = readDesktopPositions();
    const saved = desktopPositions ?? positions;
    if (!anchor && !saved.has(sessionKey)) return;
    saved.delete(sessionKey);
    if (anchor) saved.set(sessionKey, anchor);
    if (saved.size > SESSION_SCROLL_MEMORY_LIMIT) {
        const oldest = saved.keys().next().value;
        if (oldest !== undefined) saved.delete(oldest);
    }
    if (desktopPositions) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify([...saved]));
        } catch {
            if (anchor) positions.set(sessionKey, anchor);
            else positions.delete(sessionKey);
        }
    }
};

export const rememberOutgoingSessionScrollPosition = (
    sessionKey: string,
    atEnd: boolean,
    anchor: MessageViewportAnchor | null,
): void => {
    if (!atEnd && anchor === null) return;
    rememberSessionScrollPosition(sessionKey, atEnd ? null : anchor);
};

export const rememberSessionViewport = (sessionKey: string, scroller: HTMLElement, atEnd: boolean): void => {
    rememberOutgoingSessionScrollPosition(
        sessionKey,
        atEnd,
        atEnd ? null : captureMessageViewportAnchor(scroller),
    );
};
