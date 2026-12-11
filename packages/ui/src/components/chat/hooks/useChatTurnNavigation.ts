import React from 'react';

type ChatHashTarget =
    | { kind: 'turn'; id: string }
    | { kind: 'message'; id: string };

const parseChatHashTarget = (hashValue: string): ChatHashTarget | null => {
    const value = hashValue.startsWith('#') ? hashValue.slice(1) : hashValue;
    if (!value) {
        return null;
    }

    const turnMatch = value.match(/^turn-(.+)$/);
    if (turnMatch?.[1]) {
        return { kind: 'turn', id: turnMatch[1] };
    }

    const messageMatch = value.match(/^message-(.+)$/);
    if (messageMatch?.[1]) {
        return { kind: 'message', id: messageMatch[1] };
    }

    return null;
};

type TurnOffsetTarget =
    | { kind: 'noop' }
    | { kind: 'resume'; belowLastPrompt: boolean }
    | { kind: 'turn'; turnId: string };

const resolvePromptPosition = (promptTurnIds: string[], turnIds: string[], activeTurnId: string | null): number => {
    const last = promptTurnIds.length - 1;
    if (!activeTurnId) {
        return last;
    }
    const promptIndex = promptTurnIds.indexOf(activeTurnId);
    if (promptIndex >= 0) {
        return promptIndex;
    }
    const activeIndex = turnIds.indexOf(activeTurnId);
    if (activeIndex < 0) {
        return last;
    }
    const prompts = new Set(promptTurnIds);
    const promptsAbove = turnIds.slice(0, activeIndex).filter((turnId) => prompts.has(turnId)).length;
    return promptsAbove - 0.5;
};

export const resolveTurnOffsetTarget = (
    promptTurnIds: string[],
    turnIds: string[],
    activeTurnId: string | null,
    offset: number,
): TurnOffsetTarget => {
    if (offset === 0 || promptTurnIds.length === 0) {
        return { kind: 'noop' };
    }

    const position = resolvePromptPosition(promptTurnIds, turnIds, activeTurnId);
    const target = position + offset;
    const targetIndex = offset < 0 ? Math.ceil(target) : Math.floor(target);

    if (targetIndex >= promptTurnIds.length) {
        return { kind: 'resume', belowLastPrompt: position > promptTurnIds.length - 1 };
    }

    const targetTurnId = promptTurnIds[Math.max(0, targetIndex)];
    if (!targetTurnId) {
        return { kind: 'noop' };
    }

    return { kind: 'turn', turnId: targetTurnId };
};

const setHash = (hash: string | null): void => {
    if (typeof window === 'undefined') {
        return;
    }

    const nextHash = hash ? `#${hash}` : '';
    const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
};

interface UseChatTurnNavigationOptions {
    sessionId: string | null;
    turnIds: string[];
    activeTurnId: string | null;
    promptTurnIds: string[];
    scrollToTurn: (turnId: string, options?: { behavior?: ScrollBehavior }) => Promise<boolean>;
    scrollToMessage: (messageId: string, options?: { behavior?: ScrollBehavior }) => Promise<boolean>;
    resumeToBottom: () => void;
}

interface ChatTurnNavigation {
    scrollToTurnId: (turnId: string, options?: { behavior?: ScrollBehavior; updateHash?: boolean }) => Promise<boolean>;
    scrollToMessageId: (messageId: string, options?: { behavior?: ScrollBehavior; updateHash?: boolean }) => Promise<boolean>;
    scrollByTurnOffset: (offset: number, options?: { resumePastEnd?: boolean }) => Promise<boolean>;
    resumeToLatest: () => void;
}

export const useChatTurnNavigation = ({
    sessionId,
    turnIds,
    activeTurnId,
    promptTurnIds,
    scrollToTurn,
    scrollToMessage,
    resumeToBottom,
}: UseChatTurnNavigationOptions): ChatTurnNavigation => {
    const turnIdsRef = React.useRef({ turnIds, promptTurnIds });
    const activeTurnIdRef = React.useRef(activeTurnId);
    const reachedHashRef = React.useRef<string | null>(null);

    React.useEffect(() => {
        turnIdsRef.current = { turnIds, promptTurnIds };
    }, [promptTurnIds, turnIds]);

    React.useEffect(() => {
        activeTurnIdRef.current = activeTurnId;
    }, [activeTurnId]);

    React.useEffect(() => {
        reachedHashRef.current = null;
    }, [sessionId]);

    const writeReachedHash = React.useCallback((hash: string) => {
        setHash(hash);
        reachedHashRef.current = `#${hash}`;
    }, []);

    const scrollToTurnId = React.useCallback(async (
        turnId: string,
        options?: { behavior?: ScrollBehavior; updateHash?: boolean },
    ): Promise<boolean> => {
        if (!turnId) {
            return false;
        }

        if (options?.updateHash !== false) {
            writeReachedHash(`turn-${turnId}`);
        }

        return scrollToTurn(turnId, { behavior: options?.behavior });
    }, [scrollToTurn, writeReachedHash]);

    const scrollToMessageId = React.useCallback(async (
        messageId: string,
        options?: { behavior?: ScrollBehavior; updateHash?: boolean },
    ): Promise<boolean> => {
        if (!messageId) {
            return false;
        }

        if (options?.updateHash !== false) {
            writeReachedHash(`message-${messageId}`);
        }

        return scrollToMessage(messageId, { behavior: options?.behavior });
    }, [scrollToMessage, writeReachedHash]);

    const scrollByTurnOffset = React.useCallback(async (
        offset: number,
        options?: { resumePastEnd?: boolean },
    ): Promise<boolean> => {
        const { turnIds, promptTurnIds } = turnIdsRef.current;
        const target = resolveTurnOffsetTarget(promptTurnIds, turnIds, activeTurnIdRef.current, offset);

        if (target.kind === 'noop') {
            return offset === 0;
        }

        if (target.kind === 'resume') {
            if (options?.resumePastEnd === false) {
                if (target.belowLastPrompt) {
                    return false;
                }
                const lastTurnId = promptTurnIds[promptTurnIds.length - 1];
                return lastTurnId ? scrollToTurnId(lastTurnId, { behavior: 'auto' }) : false;
            }

            setHash(null);
            resumeToBottom();
            return true;
        }

        return scrollToTurnId(target.turnId, { behavior: 'auto' });
    }, [resumeToBottom, scrollToTurnId]);

    const resumeToLatest = React.useCallback(() => {
        setHash(null);
        resumeToBottom();
    }, [resumeToBottom]);

    React.useEffect(() => {
        if (!sessionId || typeof window === 'undefined') {
            return;
        }

        const applyHash = (hashChanged: boolean) => {
            const hash = window.location.hash;
            const target = parseChatHashTarget(hash);
            if (!target) {
                return;
            }

            if (!hashChanged && reachedHashRef.current === hash) {
                return;
            }

            const scroll = target.kind === 'turn'
                ? scrollToTurnId(target.id, { behavior: 'auto', updateHash: false })
                : scrollToMessageId(target.id, { behavior: 'auto', updateHash: false });
            void scroll.then((arrived) => {
                if (arrived) {
                    reachedHashRef.current = hash;
                }
            });
        };
        const handleHashChange = () => applyHash(true);

        applyHash(false);
        window.addEventListener('hashchange', handleHashChange);
        return () => {
            window.removeEventListener('hashchange', handleHashChange);
        };
    }, [sessionId, scrollToMessageId, scrollToTurnId, turnIds.length]);

    return {
        scrollToTurnId,
        scrollToMessageId,
        scrollByTurnOffset,
        resumeToLatest,
    };
};
