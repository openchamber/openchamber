import { beforeEach, describe, expect, test } from 'bun:test';
import type { AssistantMessage, Message, SyntheticMessage, UserMessage } from '@/lib/opencode/model';
import { projectTurnRecords } from './projectTurnRecords';
import { buildHistoryEntries, findFirstVisibleMessageId, type TimelineEntry } from './timelineEntries';
import type { ChatMessageEntry, TurnProjectionResult, TurnRecord } from './types';

const user = (id: string): ChatMessageEntry => {
    const info: UserMessage = { id, sessionID: 's', role: 'user', time: { created: 1 } };
    return { info, parts: [{ id: `${id}_text`, sessionID: 's', messageID: id, type: 'text', text: id }] };
};

const assistant = (id: string, extra: Partial<AssistantMessage> = {}): ChatMessageEntry => {
    const info: AssistantMessage = { id, sessionID: 's', role: 'assistant', time: { created: 1 }, agent: 'build', providerID: 'p', modelID: 'm', ...extra };
    return { info, parts: [] };
};

const notice = (id: string): ChatMessageEntry => {
    const info: SyntheticMessage = { id, sessionID: 's', role: 'synthetic', time: { created: 1 }, text: 'note' };
    return { info, parts: [] };
};

const shell = (id: string): ChatMessageEntry => {
    const info: Extract<Message, { role: 'shell' }> = {
        id, sessionID: 's', role: 'shell', time: { created: 1 }, shellID: id, command: 'pwd', status: 'exited',
    };
    return { info, parts: [] };
};

const turnsOf = (count: number): ChatMessageEntry[] => Array.from({ length: count }, (_, index) => [
    user(`u${index}`),
    assistant(`a${index}`),
]).flat();

// Mirrors useTurnRecords: each projection reuses the previous one's
// unchanged turn records.
let previousProjection: TurnProjectionResult | null = null;

const build = (messages: ChatMessageEntry[], previous: TimelineEntry[], tail?: ChatMessageEntry) => {
    const projection = projectTurnRecords(messages, { previousProjection });
    previousProjection = projection;
    // The last turn is the live tail; history is everything before it.
    const staticTurns: TurnRecord[] = projection.turns.slice(0, -1);
    return buildHistoryEntries({
        staticTurns,
        lastTurnId: projection.lastTurnId,
        turnsWithLaterAssistant: new Set(),
        messages,
        ungroupedMessageIds: projection.ungroupedMessageIds,
        hasStreamingTurn: true,
        trailingEntryFirstMessage: tail ?? projection.turns.at(-1)?.userMessage,
    }, previous);
};

const reusedCount = (before: TimelineEntry[], after: TimelineEntry[]): number => {
    const previous = new Set(before);
    return after.filter((entry) => previous.has(entry)).length;
};

describe('buildHistoryEntries', () => {
    beforeEach(() => {
        previousProjection = null;
    });

    test('links each turn to the first message of the row after it', () => {
        const messages = turnsOf(3);
        const entries = build(messages, []);

        expect(entries.map((entry) => entry.key)).toEqual(['turn:u0', 'turn:u1']);
        const [first, second] = entries;
        expect(first?.kind === 'turn' && first.nextEntryFirstMessage).toBe(messages[2]);
        // The last history turn points at the live tail's first message.
        expect(second?.kind === 'turn' && second.nextEntryFirstMessage).toBe(messages[4]);
    });

    test('a rebuild with unchanged rows returns the previous array', () => {
        const messages = turnsOf(50);
        const first = build(messages, []);

        expect(build(messages, first)).toBe(first);
    });

    test('a new turn adds one row and keeps every existing row object', () => {
        const messages = turnsOf(50);
        const before = build(messages, []);
        const grown = [...messages, user('u50'), assistant('a50')];

        const after = build(grown, before);

        expect(before).toHaveLength(49);
        expect(after).toHaveLength(50);
        // The old memos allocated a fresh object for every row on each
        // rebuild, so all 49 mounted rows re-rendered; now only the row of
        // the turn that left the live tail is new.
        expect(reusedCount(before, after)).toBe(49);
    });

    test('a turn re-projected under the same id gets a new row object', () => {
        const messages = turnsOf(5);
        const before = build(messages, []);
        const changed = [...messages];
        changed[3] = { ...assistant('a1'), parts: [{ id: 'p', sessionID: 's', messageID: 'a1', type: 'text', text: 'edited' }] };

        const after = build(changed, before);
        const beforeRow = before.find((entry) => entry.key === 'turn:u1');
        const afterRow = after.find((entry) => entry.key === 'turn:u1');

        expect(afterRow).not.toBe(beforeRow);
        expect(reusedCount(before, after)).toBe(before.length - 1);
    });

    test('keeps a notice outside any turn in its place between turns', () => {
        const messages = [notice('n0'), ...turnsOf(2)];
        const entries = build(messages, []);

        expect(entries.map((entry) => entry.key)).toEqual(['msg:n0', 'turn:u0']);
        const [noticeRow, turnRow] = entries;
        expect(noticeRow?.kind === 'ungrouped' && noticeRow.nextMessage).toBe(messages[1]);
        expect(turnRow?.kind === 'turn' && turnRow.nextEntryFirstMessage).toBe(messages[3]);
    });

    test('a turn hands its footer to the wake reply after it only when the same agent and model answer', () => {
        const answer = (id: string, modelID = 'm', text = 'done'): ChatMessageEntry => ({
            ...assistant(id, { modelID, finish: 'stop' }),
            parts: text ? [{ id: `${id}_text`, sessionID: 's', messageID: id, type: 'text', text }] : [],
        });
        const messages = [
            user('u0'), answer('a0'), notice('w1'), answer('a1'), notice('w2'), answer('a2', 'other'),
            user('u3'), answer('a3'), notice('w4'), answer('a4', 'm', ''), user('u5'), answer('a5'),
        ];
        const footerMoves = Object.fromEntries(build(messages, []).map((entry) => [entry.key, entry.kind === 'turn' && entry.footerMovesOn === true]));

        // A wake reply with no text draws no footer, so the answer before it keeps its own.
        expect(footerMoves).toEqual({ 'turn:u0': true, 'turn:w1': false, 'turn:w2': false, 'turn:u3': false, 'turn:w4': false });
    });

    test('a prompt from another session counts as a wake, unless this session takes its prompts from there', () => {
        const answer = (id: string): ChatMessageEntry => ({
            ...assistant(id, { finish: 'stop' }),
            parts: [{ id: `${id}_text`, sessionID: 's', messageID: id, type: 'text', text: 'done' }],
        });
        const fromLead = user('p1');
        fromLead.info.metadata = { openchamber: { promptedBy: { sessionID: 'ses_lead' } } };
        const messages = [user('u0'), answer('a0'), fromLead, answer('a1'), user('u2'), answer('a2')];
        const footerMovesOn = (sessionPromptsAreOwn: boolean) => {
            const projection = projectTurnRecords(messages);
            const [first] = buildHistoryEntries({
                staticTurns: projection.turns.slice(0, -1), lastTurnId: projection.lastTurnId, turnsWithLaterAssistant: new Set(), messages,
                ungroupedMessageIds: projection.ungroupedMessageIds, hasStreamingTurn: true, trailingEntryFirstMessage: messages[4], sessionPromptsAreOwn,
            }, []);
            return first?.kind === 'turn' && first.footerMovesOn === true;
        };

        expect(footerMovesOn(false)).toBe(true);
        expect(footerMovesOn(true)).toBe(false);
    });

    test('marks only the first drawn row as the first row', () => {
        // A skipped synthetic message renders nothing, so the shell row after
        // it opens the transcript; a second shell row never does.
        const messages = [notice('n0'), shell('sh1'), shell('sh2'), user('u0'), assistant('a0')];
        expect(findFirstVisibleMessageId(messages)).toBe('sh1');
        const entries = build(messages, []);
        const ungrouped = entries.flatMap((entry) => (entry.kind === 'ungrouped' ? [entry] : []));
        expect(ungrouped.find((entry) => entry.message.info.id === 'sh1')?.isFirstRow).toBe(true);
        expect(ungrouped.find((entry) => entry.message.info.id === 'sh2')?.isFirstRow).toBe(false);
    });
});
