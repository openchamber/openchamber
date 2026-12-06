import { describe, expect, test } from 'bun:test';
import type { Message, Part } from '@/lib/opencode/model';
import { projectTurnRecords } from './projectTurnRecords';
import type { ChatMessageEntry } from './types';

function createMessageEntry({
    id,
    role,
    createdAt,
}: {
    id: string;
    role: 'user' | 'assistant' | 'system';
    createdAt: number;
}): ChatMessageEntry {
    return {
        info: {
            id,
            role,
            time: { created: createdAt },
        } as Message,
        parts: [] as Part[],
    };
}

describe('projectTurnRecords', () => {
    test('keeps a notice before the first step in the prompt\'s turn', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const notice: ChatMessageEntry = {
            info: { id: 'n1', sessionID: 'ses_1', role: 'synthetic', time: { created: 2 }, text: 'wait', description: 'Waiting for quota reset' },
            parts: [],
        };

        const first = projectTurnRecords([user]);
        const projection = projectTurnRecords([user, notice], { previousProjection: first });

        expect(projection.turns).toHaveLength(1);
        expect(projection.turns[0]?.waitingNotices).toEqual([notice]);
        expect(projection.ungroupedMessageIds.size).toBe(0);
        expect(projection.turns[0]).not.toBe(first.turns[0]!);
    });

    test('leaves a notice after an answer between the turns', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const answer = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const notice: ChatMessageEntry = {
            info: { id: 'n1', sessionID: 'ses_1', role: 'synthetic', time: { created: 3 }, text: 'x', description: 'Loaded AGENTS.md' },
            parts: [],
        };

        const projection = projectTurnRecords([user, answer, notice]);

        expect(projection.turns[0]?.waitingNotices).toBeUndefined();
        expect([...projection.ungroupedMessageIds]).toEqual(['n1']);
    });

    test('groups assistant replies under their parent user turn', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });

        const projection = projectTurnRecords([user, assistant]);

        expect(projection.turns).toHaveLength(1);
        expect(projection.turns[0]?.turnId).toBe('u1');
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1']);
        expect(projection.ungroupedMessageIds.size).toBe(0);
    });

    test('splits consecutive assistant replies across the user turns they follow', () => {
        const user1 = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant1 = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const user2 = createMessageEntry({ id: 'u2', role: 'user', createdAt: 3 });
        const assistant2 = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });

        const projection = projectTurnRecords([user1, assistant1, user2, assistant2]);

        expect(projection.turns).toHaveLength(2);
        expect(projection.turns[0]?.turnId).toBe('u1');
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1']);
        expect(projection.turns[1]?.turnId).toBe('u2');
        expect(projection.turns[1]?.assistantMessageIds).toEqual(['a2']);
        expect(projection.ungroupedMessageIds.size).toBe(0);
    });

    test('does not render an assistant reply that arrives before any user turn', () => {
        // A page loaded from the middle of a session can start on an assistant
        // message; it has no turn to belong to and must not invent one.
        const orphan = createMessageEntry({ id: 'a0', role: 'assistant', createdAt: 1 });
        const user1 = createMessageEntry({ id: 'u1', role: 'user', createdAt: 2 });
        const assistant1 = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 3 });

        const projection = projectTurnRecords([orphan, user1, assistant1]);

        expect(projection.turns).toHaveLength(1);
        expect(projection.turns[0]?.turnId).toBe('u1');
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1']);
        expect(projection.ungroupedMessageIds.has('a0')).toBe(false);
        expect(projection.indexes.messageToTurnId.has('a0')).toBe(false);
    });

    test('does not render orphan assistant messages as standalone ungrouped entries', () => {
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 1 });

        const projection = projectTurnRecords([assistant]);

        expect(projection.turns).toHaveLength(0);
        expect(projection.ungroupedMessageIds.has('a1')).toBe(false);
        expect(projection.indexes.messageToTurnId.has('a1')).toBe(false);
    });

    test('opens wake turns after a finished reply even when no earlier user prompt is in the window', () => {
        const finished: ChatMessageEntry = {
            info: { id: 'a0', sessionID: 'ses_1', role: 'assistant', time: { created: 1, completed: 2 }, agent: 'build', providerID: 'p', modelID: 'm', finish: 'stop' },
            parts: [],
        };
        const timer: ChatMessageEntry = {
            info: {
                id: 't1', sessionID: 'ses_1', role: 'synthetic', time: { created: 3 }, text: 'Timer finished', description: 'Timer (10 min)',
                metadata: { source: 'openchamber-wait', subject: 'Timer', outcome: 'fired', summary: '10 min passed', extension: null, type: 'timer', minutes: 10 },
            },
            parts: [],
        };
        const reply1: ChatMessageEntry = {
            info: { id: 'a1', sessionID: 'ses_1', role: 'assistant', time: { created: 4, completed: 5 }, agent: 'build', providerID: 'p', modelID: 'm', finish: 'stop' },
            parts: [],
        };
        const shell: ChatMessageEntry = {
            info: {
                id: 'sh1', sessionID: 'ses_1', role: 'synthetic', time: { created: 6 }, text: 'failed',
                metadata: { source: 'shell', shellID: 's1', state: 'completed', exit: 1 },
            },
            parts: [],
        };
        const reply2: ChatMessageEntry = {
            info: { id: 'a2', sessionID: 'ses_1', role: 'assistant', time: { created: 7, completed: 8 }, agent: 'build', providerID: 'p', modelID: 'm', finish: 'stop' },
            parts: [],
        };

        const projection = projectTurnRecords([finished, timer, reply1, shell, reply2]);

        expect(projection.turns.map((turn) => turn.turnId)).toEqual(['t1', 'sh1']);
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1']);
        expect(projection.turns[1]?.assistantMessageIds).toEqual(['a2']);
        expect(projection.ungroupedMessageIds.size).toBe(0);
    });

    test('opens a turn at a subagent run report so the parent reply renders under it', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const report: ChatMessageEntry = {
            info: {
                id: 's1',
                sessionID: 'ses_1',
                role: 'synthetic',
                time: { created: 3 },
                text: '<subagent sessionID="ses_child" state="completed" description="review">\nok\n</subagent>',
                metadata: { source: 'subagent', childID: 'ses_child', state: 'completed' },
            },
            parts: [],
        };
        const reaction = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });

        const projection = projectTurnRecords([user, assistant, report, reaction]);

        expect(projection.turns.map((turn) => turn.turnId)).toEqual(['u1', 's1']);
        expect(projection.turns[1]?.assistantMessageIds).toEqual(['a2']);
        expect(projection.ungroupedMessageIds.has('s1')).toBe(false);
    });

    test('opens a turn at a compaction so the steps after it render under it', () => {
        // OpenCode compacts mid-run and the agent carries on; those steps must
        // not rejoin the prompt's turn and push the compaction above the prompt.
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const before = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const compaction: ChatMessageEntry = {
            info: { id: 'c1', sessionID: 'ses_1', role: 'compaction', time: { created: 3 }, status: 'completed', reason: 'auto', summary: 'Objective' },
            parts: [],
        };
        const after = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });

        const projection = projectTurnRecords([user, before, compaction, after]);

        expect(projection.turns.map((turn) => turn.turnId)).toEqual(['u1', 'c1']);
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1']);
        expect(projection.turns[1]?.assistantMessageIds).toEqual(['a2']);
        expect(projection.ungroupedMessageIds.has('c1')).toBe(false);
    });

    test('keeps non-assistant orphan messages available as ungrouped entries', () => {
        const system = createMessageEntry({ id: 's1', role: 'system', createdAt: 1 });

        const projection = projectTurnRecords([system]);

        expect(projection.turns).toHaveLength(0);
        expect(projection.ungroupedMessageIds.has('s1')).toBe(true);
    });

    test('reuses unchanged turn records from the previous projection', () => {
        const user1 = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant1 = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const user2 = createMessageEntry({ id: 'u2', role: 'user', createdAt: 3 });
        const assistant2 = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });
        const initial = projectTurnRecords([user1, assistant1, user2, assistant2]);
        const updatedAssistant2 = {
            ...assistant2,
            parts: [{ type: 'text', text: 'stream update' } as Part],
        };

        const next = projectTurnRecords([user1, assistant1, user2, updatedAssistant2], {
            previousProjection: initial,
        });

        expect(next.turns[0]).toBe(initial.turns[0]);
        expect(next.turns[1]).not.toBe(initial.turns[1]);
    });

    test('hydrates updated turns when a previous projection exists but no turn is reusable', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const initial = projectTurnRecords([user, assistant]);
        const updatedAssistant = {
            ...assistant,
            parts: [{ id: 'tool_1', type: 'tool', tool: 'bash', state: { status: 'completed' } } as Part],
        };

        const next = projectTurnRecords([user, updatedAssistant], {
            previousProjection: initial,
        });

        expect(next.turns).toHaveLength(1);
        expect(next.turns[0]).not.toBe(initial.turns[0]);
        expect(next.turns[0]?.hasTools).toBe(true);
        expect(next.turns[0]?.activityParts).toHaveLength(1);
        expect(next.turns[0]?.stream.isStreaming).toBe(true);
        expect(next.turns[0]?.stream.isRetrying).toBe(false);
    });

    test('reuses the whole turns array when every turn is unchanged', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const initial = projectTurnRecords([user, assistant]);

        const next = projectTurnRecords([user, assistant], {
            previousProjection: initial,
        });

        expect(next.turns).toBe(initial.turns);
        expect(next.turns[0]).toBe(initial.turns[0]);
    });

    test('merges turns started by hidden user messages when merging is enabled', () => {
        const user1 = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        user1.parts = [{ id: 'p1', type: 'text', text: 'visible prompt' } as Part];
        const assistant1 = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const hiddenUser = createMessageEntry({ id: 'u2', role: 'user', createdAt: 3 });
        const assistant2 = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });

        const projection = projectTurnRecords([user1, assistant1, hiddenUser, assistant2], {
            mergeHiddenUserTurns: true,
        });

        expect(projection.turns).toHaveLength(1);
        expect(projection.turns[0]?.turnId).toBe('u1');
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1', 'a2']);
        expect(projection.ungroupedMessageIds.has('u2')).toBe(false);
    });

    test('keeps hidden user messages as separate turns when merging is disabled', () => {
        const user1 = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant1 = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const hiddenUser = createMessageEntry({ id: 'u2', role: 'user', createdAt: 3 });
        const assistant2 = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });

        const projection = projectTurnRecords([user1, assistant1, hiddenUser, assistant2]);

        expect(projection.turns).toHaveLength(2);
        expect(projection.turns[1]?.turnId).toBe('u2');
    });

    test('does not merge a hidden user message when there is no previous turn', () => {
        const hiddenUser = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });

        const projection = projectTurnRecords([hiddenUser, assistant], {
            mergeHiddenUserTurns: true,
        });

        expect(projection.turns).toHaveLength(1);
        expect(projection.turns[0]?.turnId).toBe('u1');
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1']);
    });

    test('chains merges across consecutive hidden user messages', () => {
        const user1 = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        user1.parts = [{ id: 'p1', type: 'text', text: 'visible prompt' } as Part];
        const assistant1 = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        const hidden1 = createMessageEntry({ id: 'u2', role: 'user', createdAt: 3 });
        const assistant2 = createMessageEntry({ id: 'a2', role: 'assistant', createdAt: 4 });
        const hidden2 = createMessageEntry({ id: 'u3', role: 'user', createdAt: 5 });
        const assistant3 = createMessageEntry({ id: 'a3', role: 'assistant', createdAt: 6 });

        const projection = projectTurnRecords([user1, assistant1, hidden1, assistant2, hidden2, assistant3], {
            mergeHiddenUserTurns: true,
        });

        expect(projection.turns).toHaveLength(1);
        expect(projection.turns[0]?.assistantMessageIds).toEqual(['a1', 'a2', 'a3']);
    });

    test('keeps assistant text out of the activity, around a pending question too', () => {
        const user = createMessageEntry({ id: 'u1', role: 'user', createdAt: 1 });
        user.parts = [{ id: 'p1', type: 'text', text: 'prompt' } as Part];
        const assistant = createMessageEntry({ id: 'a1', role: 'assistant', createdAt: 2 });
        // The turn is blocked waiting for the user's answer: no finish and a
        // pending question tool part, with context text before the question.
        assistant.parts = [
            { id: 'ap1', type: 'text', text: 'context before the question' } as Part,
            {
                id: 'ap2',
                type: 'tool',
                callID: 'c1',
                tool: 'question',
                state: { status: 'pending' },
            } as Part,
        ];

        const projection = projectTurnRecords([user, assistant]);

        const turn = projection.turns[0];
        expect(turn?.activityParts.map((activity) => [activity.partIndex, activity.kind])).toEqual([[1, 'tool']]);
    });
});
