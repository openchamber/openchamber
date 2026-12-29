import React from 'react';

import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { useSurfaceAttention } from '@/hooks/useSurfaceAttention';
import { isSurfaceAttended } from '@/lib/surfaceAttention';
import { beginSessionVisit, endSessionVisit, endSessionVisitSoon, readVisitBaseline } from '@/sync/session-unread';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { startedReplyCommands } from '@/lib/opencode/reply-command';
import { useSessionMessagesSelector } from '@/sync/sync-context';
import { planExchanges } from '../lib/turns/exchanges';
import type { SupersededTurns } from '../lib/turns/timelineRows';
import type { RenderEntry } from './types';

const readHeldTurns = (): ReadonlySet<string> => {
    const held = new Set<string>();
    const holdAround = (node: Node | null) => {
        const element = node instanceof Element ? node : node?.parentElement;
        for (let row = element?.closest('[data-turn-row]'); row; row = row.parentElement?.closest('[data-turn-row]')) {
            held.add(row.getAttribute('data-turn-row') ?? '');
        }
    };
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed) holdAround(selection.anchorNode);
    for (const editor of document.querySelectorAll('textarea, [contenteditable="true"], [data-comment-turn]')) {
        const turnId = editor.getAttribute('data-comment-turn');
        if (turnId) held.add(turnId);
        else holdAround(editor);
    }
    return held;
};

export const createTurnHeldCheck = (): ((turnId: string) => boolean) => {
    let held: ReadonlySet<string> | null = null;
    return (turnId) => (held ??= readHeldTurns()).has(turnId);
};

export const useSupersededTurns = (sessionKey: string, directory: string | undefined, entries: readonly RenderEntry[]): SupersededTurns => {
    const sessionPromptsAreOwn = useGlobalSessionsStore((state) => isOperatorChildSession(state.entityById.get(sessionKey)));
    const startedCommands = useSessionMessagesSelector(sessionKey, directory, startedReplyCommands);
    const plan = React.useMemo(
        () => planExchanges(entries, sessionPromptsAreOwn, new Set(startedCommands ? startedCommands.split('\u0001') : [])),
        [entries, sessionPromptsAreOwn, startedCommands],
    );
    const [visit, setVisit] = React.useState(0);
    const witnessedRef = React.useRef({ sessionKey, turnIds: new Set<string>() });
    if (witnessedRef.current.sessionKey !== sessionKey) witnessedRef.current = { sessionKey, turnIds: new Set() };
    const baselineRef = React.useRef<{ sessionKey: string; visit: number; viewed: number | undefined } | null>(null);
    const leftRef = React.useRef(false);
    const returning = leftRef.current;
    if (returning || baselineRef.current?.sessionKey !== sessionKey || baselineRef.current.visit !== visit) {
        baselineRef.current = { sessionKey, visit, viewed: readVisitBaseline(sessionKey) };
    }

    useSurfaceAttention(sessionKey, (attended) => {
        if (!attended) {
            const { turnIds } = witnessedRef.current;
            const isTurnHeld = createTurnHeldCheck();
            for (const turnId of turnIds) if (!isTurnHeld(turnId)) turnIds.delete(turnId);
            endSessionVisit(sessionKey);
            setVisit((current) => current + 1);
            return;
        }
        queueMicrotask(() => setVisit((current) => current + 1));
    }, () => {
        beginSessionVisit(sessionKey);
        if (!leftRef.current) return;
        leftRef.current = false;
        setVisit((current) => current + 1);
    }, () => {
        leftRef.current = true;
        witnessedRef.current.turnIds.clear();
        endSessionVisitSoon(sessionKey);
    });

    const keepEarlierReplies = useUIStore((state) => state.keepEarlierReplies);
    const previousRef = React.useRef<SupersededTurns | null>(null);
    return React.useMemo(() => {
        const witnessed = witnessedRef.current.turnIds;
        const folded = new Set<string>();
        const isTurnHeld = createTurnHeldCheck();
        for (const [turnId, { exchangeId }] of keepEarlierReplies ? [] : plan.superseded) {
            const keepOpen = witnessed.has(turnId) && (exchangeId === plan.latestExchangeId || isTurnHeld(turnId));
            if (!keepOpen) folded.add(turnId);
        }
        if (isSurfaceAttended()) {
            for (const turnId of plan.turnIds) if (!plan.superseded.has(turnId)) witnessed.add(turnId);
        }
        const unreadSince = baselineRef.current?.viewed;
        const previous = previousRef.current;
        if (previous && previous.plan === plan && previous.unreadSince === unreadSince
            && previous.folded.size === folded.size && [...folded].every((turnId) => previous.folded.has(turnId))) return previous;
        const next = { plan, folded, unreadSince };
        previousRef.current = next;
        return next;
    }, [keepEarlierReplies, plan, returning, visit]); // oxlint-disable-line react-hooks/exhaustive-deps -- returning and visit re-evaluate the refs
};
