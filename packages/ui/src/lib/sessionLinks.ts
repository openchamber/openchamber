import { isLinkIdentifier } from '@/lib/router/messageFocus';


export interface SessionLinkTarget {
    readonly sessionId: string;
    readonly messageId: string | null;
}

export type SessionLinkForm =
    | { readonly kind: 'deep-link' }
    | { readonly kind: 'web'; readonly origin: string; readonly pathname: string };

const DEEP_LINK_PREFIX = 'openchamber://session/';

export const buildSessionLink = (sessionId: string): string => `${DEEP_LINK_PREFIX}${sessionId}`;

export const buildSessionTargetLink = (sessionId: string, messageId: string | null, form: SessionLinkForm): string | null => {
    if (!isLinkIdentifier(sessionId) || (messageId !== null && !isLinkIdentifier(messageId))) return null;
    if (form.kind === 'deep-link') {
        return messageId === null ? buildSessionLink(sessionId) : `${DEEP_LINK_PREFIX}${sessionId}?message=${messageId}`;
    }
    let url: URL;
    try {
        url = new URL(form.pathname, form.origin);
    } catch {
        return null;
    }
    url.searchParams.set('session', sessionId);
    if (messageId !== null) url.searchParams.set('message', messageId);
    return url.toString();
};

const BARE_SESSION_ID_RE = /^\/?(ses_[A-Za-z0-9_-]+)$/;

const parseTarget = (sessionId: string | null | undefined, messageId: string | null): SessionLinkTarget | null => {
    if (!sessionId || !isLinkIdentifier(sessionId)) return null;
    if (messageId === null) return { sessionId, messageId: null };
    return isLinkIdentifier(messageId) ? { sessionId, messageId } : null;
};

export const bareSessionId = (text: string): string | null => {
    const trimmed = text.trim();
    const sessionId = BARE_SESSION_ID_RE.exec(trimmed)?.[1];
    return sessionId === trimmed && parseTarget(sessionId, null) ? sessionId : null;
};

export const parseSessionLink = (href: string, ownOrigins: readonly string[]): SessionLinkTarget | null => {
    const bareSessionId = BARE_SESSION_ID_RE.exec(href.trim())?.[1];
    if (bareSessionId) return parseTarget(bareSessionId, null);

    let url: URL;
    try {
        url = new URL(href);
    } catch {
        return null;
    }

    if (url.protocol === 'openchamber:') {
        const segments = [url.host, ...url.pathname.split('/')].filter(Boolean);
        if (segments[0]?.toLowerCase() !== 'session' || segments.length !== 2) return null;
        return parseTarget(segments[1], url.searchParams.get('message'));
    }

    if ((url.protocol === 'http:' || url.protocol === 'https:') && ownOrigins.includes(url.origin)) {
        return parseTarget(url.searchParams.get('session'), url.searchParams.get('message'));
    }

    return null;
};

export const isSessionDeepLink = (href: string): boolean => (
    href.toLowerCase().startsWith(DEEP_LINK_PREFIX) && parseSessionLink(href, []) !== null
);

const LINK_CANDIDATE = /openchamber:\/\/session\/[^\s<>()"'`]+|https?:\/\/[^\s<>()"'`]+/gi;

interface SessionLinkRange {
    readonly start: number;
    readonly end: number;
    readonly link: string;
    readonly target: SessionLinkTarget;
}

export const sessionLinkKey = (target: SessionLinkTarget): string => `${target.sessionId}:${target.messageId ?? ''}`;

export const findSessionLinks = (text: string, ownOrigins: readonly string[]): SessionLinkRange[] => {
    if (!text.includes('session')) return [];
    const found: SessionLinkRange[] = [];
    for (const match of text.matchAll(LINK_CANDIDATE)) {
        const link = match[0].replace(/[.,;:!?]+$/, '');
        if (!link.includes('session')) continue;
        const target = parseSessionLink(link, ownOrigins);
        if (target) found.push({ start: match.index, end: match.index + link.length, link, target });
    }
    return found;
};

const PROSE_SESSION_ID = /(?<![\w./=:#?&-])ses_[A-Za-z0-9]{20,124}(?![\w-]|\.\w)/g;

export const findBareSessionIds = (text: string): Array<{ readonly start: number; readonly end: number; readonly sessionId: string }> => {
    if (!text.includes('ses_')) return [];
    return Array.from(text.matchAll(PROSE_SESSION_ID), (match) => ({ start: match.index, end: match.index + match[0].length, sessionId: match[0] }));
};
