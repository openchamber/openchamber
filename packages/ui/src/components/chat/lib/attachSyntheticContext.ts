
import type { Part, TextPart } from '@/lib/opencode/model';
import { isLeadBoundary } from '@/lib/leadConversation';
import { readContextPart } from '@/lib/messages/contextParts';
import { readSessionNotice, sessionNoticePart, sessionReportPart, type SessionNotice, type SessionNoticePlacement } from '@/lib/opencode/session-notices';

import { createRunTracker, reportFoldOf } from './runningStep';
import { createNoticeTurnSplitter, isSkippedTimelineRole, isBackgroundReportEntry } from './timelineRoles';
import type { ChatMessageEntry } from './turns/types';

const contextPartFromSyntheticMessage = (message: ChatMessageEntry): TextPart => {
    const info = message.info;
    const text = info.role === 'synthetic' ? info.text : '';
    return {
        id: `ctx:${info.id}`,
        sessionID: info.sessionID,
        messageID: info.id,
        type: 'text',
        text,
        metadata: info.metadata,
    };
};

type MergedEntry = { contextParts: Part[]; merged: ChatMessageEntry };
const mergedByUserEntry = new WeakMap<ChatMessageEntry, MergedEntry>();

const sameParts = (left: Part[], right: Part[]): boolean => {
    if (left.length !== right.length) return false;
    return left.every((part, index) => part === right[index]);
};

const withContextParts = (message: ChatMessageEntry, contextParts: Part[]): ChatMessageEntry => {
    const cached = mergedByUserEntry.get(message);
    if (cached && sameParts(cached.contextParts, contextParts)) {
        return cached.merged;
    }
    const merged: ChatMessageEntry = { ...message, parts: [...contextParts, ...message.parts] };
    mergedByUserEntry.set(message, { contextParts, merged });
    return merged;
};

type StepWithNotices = { before: Part[]; after: Part[]; merged: ChatMessageEntry };
const stepsByEntry = new WeakMap<ChatMessageEntry, StepWithNotices>();

const withNoticeParts = (message: ChatMessageEntry, before: Part[], after: Part[]): ChatMessageEntry => {
    if (before.length === 0 && after.length === 0) return message;
    const cached = stepsByEntry.get(message);
    if (cached && sameParts(cached.before, before) && sameParts(cached.after, after)) {
        return cached.merged;
    }
    const merged: ChatMessageEntry = { ...message, parts: [...before, ...message.parts, ...after] };
    stepsByEntry.set(message, { before, after, merged });
    return merged;
};

const noticePartByEntry = new WeakMap<ChatMessageEntry, { ownerMessageID: string; placement: SessionNoticePlacement; part: Part }>();

const noticePartFor = (
    message: ChatMessageEntry,
    notice: SessionNotice,
    ownerMessageID: string,
    placement: SessionNoticePlacement,
): Part => {
    const cached = noticePartByEntry.get(message);
    if (cached && cached.ownerMessageID === ownerMessageID && cached.placement === placement) return cached.part;
    const part = sessionNoticePart(message.info, notice, ownerMessageID, placement);
    noticePartByEntry.set(message, { ownerMessageID, placement, part });
    return part;
};

const reportPartByEntry = new WeakMap<ChatMessageEntry, { ownerMessageID: string; placement: SessionNoticePlacement; part: Part }>();

const reportPartFor = (message: ChatMessageEntry, ownerMessageID: string, placement: SessionNoticePlacement): Part => {
    const cached = reportPartByEntry.get(message);
    if (cached && cached.ownerMessageID === ownerMessageID && cached.placement === placement) return cached.part;
    const part = sessionReportPart(message.info, ownerMessageID, placement);
    reportPartByEntry.set(message, { ownerMessageID, placement, part });
    return part;
};

const heldReports = new WeakSet<ChatMessageEntry>();

export const isReportHeldForStep = (message: ChatMessageEntry): boolean => heldReports.has(message);

const contextPartBySyntheticEntry = new WeakMap<ChatMessageEntry, Part>();

type StepRows = { index: number; source: ChatMessageEntry; before: Part[]; after: Part[]; folded: Map<number, Part> };
type WaitingRow = { message: ChatMessageEntry; index: number; partFor: (ownerMessageID: string) => Part };

export const attachSyntheticContext = (messages: ChatMessageEntry[]): ChatMessageEntry[] => {
    if (!messages.some((message) => isSkippedTimelineRole(message.info.role))) {
        return messages;
    }

    const result: ChatMessageEntry[] = [];
    let pendingContext: Part[] = [];
    let openUser: { index: number; source: ChatMessageEntry; contextParts: Part[] } | null = null;
    const run = createRunTracker((step: StepRows) => step.source.info);
    const steps: StepRows[] = [];
    let pendingNotices: WaitingRow[] = [];
    const splitAtNotice = createNoticeTurnSplitter();

    const flushPendingNotices = () => {
        for (const pending of pendingNotices) result.push(pending.message);
        pendingNotices = [];
    };
    const endRun = () => {
        flushPendingNotices();
        run.end();
    };
    const foldAfter = (step: StepRows, index: number, part: Part) => {
        step.after = [...step.after, part];
        step.folded.set(index, part);
    };

    for (const [index, message] of messages.entries()) {
        const role = message.info.role;
        const noticeIndex = splitAtNotice(message.info, index);

        const reportFold = reportFoldOf(run, message.info);
        if (reportFold) {
            const step = reportFold === 'step' ? run.reportStepAt(message.info.time.created) : null;
            if (step) foldAfter(step, index, reportPartFor(message, step.source.info.id, 'after'));
            else {
                heldReports.add(message);
                pendingNotices.push({ message, index, partFor: (owner) => reportPartFor(message, owner, 'before') });
            }
            pendingContext = [];
            openUser = null;
            continue;
        }

        if (isLeadBoundary(message.info) || isBackgroundReportEntry(message.info)) {
            heldReports.delete(message);
            endRun();
            pendingContext = [];
            openUser = null;
            result.push(message);
            continue;
        }

        if (role === 'synthetic' && readContextPart({ type: 'text', metadata: message.info.metadata })) {
            let part = contextPartBySyntheticEntry.get(message);
            if (!part) {
                part = contextPartFromSyntheticMessage(message);
                contextPartBySyntheticEntry.set(message, part);
            }
            if (openUser && message.info.id < openUser.source.info.id) {
                openUser.contextParts = [...openUser.contextParts, part]
                    .sort((left, right) => (left.messageID < right.messageID ? -1 : 1));
                result[openUser.index] = withContextParts(openUser.source, openUser.contextParts);
            } else {
                pendingContext.push(part);
            }
            continue;
        }

        const notice = readSessionNotice(message.info);
        if (notice) {
            const step = run.stepAt(message.info.time.created);
            if (step) {
                foldAfter(step, index, noticePartFor(message, notice, step.source.info.id, 'after'));
            } else {
                pendingNotices.push({ message, index, partFor: (owner) => noticePartFor(message, notice, owner, 'before') });
            }
            continue;
        }

        if (role === 'idle') run.idle();
        if (isSkippedTimelineRole(role)) continue;

        if (role === 'user') {
            flushPendingNotices();
            run.prompt(message.info.time.created);
            const contextParts = pendingContext;
            pendingContext = [];
            openUser = { index: result.length, source: message, contextParts };
            result.push(contextParts.length > 0 ? withContextParts(message, contextParts) : message);
            continue;
        }

        pendingContext = [];
        openUser = null;
        if (role !== 'assistant') {
            endRun();
            if (noticeIndex >= 0) result.push(messages[noticeIndex]);
            result.push(message);
            continue;
        }

        const lastStep = run.last;
        if (noticeIndex >= 0 && lastStep?.folded.has(noticeIndex)) {
            const opener = lastStep.folded.get(noticeIndex);
            lastStep.after = lastStep.after.filter((part) => part !== opener);
        }
        const before: Part[] = [];
        for (const pending of pendingNotices) {
            if (pending.index === noticeIndex) continue;
            if (noticeIndex >= 0) result.push(pending.message);
            else before.push(pending.partFor(message.info.id));
        }
        pendingNotices = [];
        if (noticeIndex >= 0) result.push(messages[noticeIndex]);
        const step: StepRows = { index: result.length, source: message, before, after: [], folded: new Map() };
        steps.push(step);
        run.step(step);
        result.push(message);
    }

    flushPendingNotices();
    for (const step of steps) result[step.index] = withNoticeParts(step.source, step.before, step.after);
    return result;
};
