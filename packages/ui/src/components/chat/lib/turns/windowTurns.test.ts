import { describe, expect, test } from 'bun:test';
import type { AssistantFinish, Message, Part } from '@/lib/opencode/model';
import { attachSyntheticContext } from '../attachSyntheticContext';
import { projectTurnRecords } from './projectTurnRecords';
import { buildTurnWindowModel, updateTurnWindowModelIncremental } from './windowTurns';
import type { ChatMessageEntry } from './types';

const entry = (info: Message): ChatMessageEntry => ({ info, parts: [] });

const answer = (id: string, finish: AssistantFinish): ChatMessageEntry => entry({
    id, sessionID: 's', role: 'assistant', time: { created: 2 }, agent: 'build', providerID: 'p', modelID: 'm', finish,
});

function message({ id, role, parentID }: { id: string; role: 'user' | 'assistant' | 'system'; parentID?: string }): ChatMessageEntry {
    return {
        info: {
            id,
            role,
            ...(parentID ? { parentID } : {}),
            time: { created: 1 },
        } as Message,
        parts: [] as Part[],
    };
}

describe('windowTurns', () => {
    test('does not map assistant messages without a parent to the current turn', () => {
        const user = message({ id: 'u1', role: 'user' });
        const assistant = message({ id: 'a1', role: 'assistant' });

        const model = buildTurnWindowModel([user, assistant]);

        expect(model.messageToTurnId.get('u1')).toBe('u1');
        expect(model.messageToTurnId.has('a1')).toBe(false);
    });

    test('incremental update does not map assistant messages without a parent to the current turn', () => {
        const user = message({ id: 'u1', role: 'user' });
        const assistant = message({ id: 'a1', role: 'assistant' });
        const base = buildTurnWindowModel([user]);

        const next = updateTurnWindowModelIncremental(base, [user], [user, assistant]);

        expect(next?.messageToTurnId.get('u1')).toBe('u1');
        expect(next?.messageToTurnId.has('a1')).toBe(false);
    });

    test('opens a turn at a notice between two answers, matching the rendered turns', () => {
        const messages: ChatMessageEntry[] = [
            entry({ id: 'u1', sessionID: 's', role: 'user', time: { created: 1 } }),
            answer('a1', 'stop'),
            entry({ id: 'idle1', sessionID: 's', role: 'idle', time: { created: 3 }, outcome: 'succeeded' }),
            entry({ id: 'sys1', sessionID: 's', role: 'system', time: { created: 3 }, text: 'Instructions updated' }),
            answer('a2', 'stop'),
        ];

        const model = buildTurnWindowModel(messages);

        expect(model.turnIds).toEqual(['u1', 'sys1']);
        expect(model.turnMessageStartIndexes).toEqual([0, 3]);
        expect(model.messageToTurnId.get('idle1')).toBe('u1');
        expect(model.turnIds).toEqual(projectTurnRecords(attachSyntheticContext(messages)).turns.map((turn) => turn.turnId));
        // Appending the reply rebuilds, since its turn starts at the notice.
        expect(updateTurnWindowModelIncremental(buildTurnWindowModel(messages.slice(0, 4)), messages.slice(0, 4), messages)).toBeNull();
    });

    test('keeps one turn when the notice sits between steps of one run', () => {
        const model = buildTurnWindowModel([
            entry({ id: 'u1', sessionID: 's', role: 'user', time: { created: 1 } }),
            answer('a1', 'tool-calls'),
            entry({ id: 'sys1', sessionID: 's', role: 'system', time: { created: 3 }, text: 'Instructions updated' }),
            answer('a2', 'stop'),
        ]);

        expect(model.turnIds).toEqual(['u1']);
    });

    test('keeps a session report the run picked up inside its turn and opens one at a report after the answer', () => {
        const report = (id: string): ChatMessageEntry => entry({
            id, sessionID: 's', role: 'synthetic', time: { created: 3 }, text: 'Done', description: 'Fix',
            metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', title: 'Fix' },
        });
        const messages: ChatMessageEntry[] = [
            entry({ id: 'u1', sessionID: 's', role: 'user', time: { created: 1 } }),
            answer('a1', 'tool-calls'),
            report('r1'),
            answer('a2', 'stop'),
            report('r2'),
            answer('a3', 'stop'),
        ];

        const model = buildTurnWindowModel(messages);

        expect(model.turnIds).toEqual(['u1', 'r2']);
        expect(model.messageToTurnId.get('r1')).toBe('u1');
        expect(model.turnIds).toEqual(projectTurnRecords(attachSyntheticContext(messages)).turns.map((turn) => turn.turnId));
        expect(updateTurnWindowModelIncremental(buildTurnWindowModel(messages.slice(0, 2)), messages.slice(0, 2), messages.slice(0, 3))).toBeNull();
    });

    test('keeps a report admitted after a steer in the steer\'s turn and opens one after an idle marker', () => {
        const report = (id: string, created: number): ChatMessageEntry => entry({
            id, sessionID: 's', role: 'synthetic', time: { created }, text: 'Done', description: 'Fix',
            metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', title: 'Fix' },
        });
        const working = entry({ id: 'a1', sessionID: 's', role: 'assistant', time: { created: 2, completed: 3 }, agent: 'build', providerID: 'p', modelID: 'm', finish: 'tool-calls' });
        const steered: ChatMessageEntry[] = [
            entry({ id: 'u1', sessionID: 's', role: 'user', time: { created: 1 } }),
            working,
            entry({ id: 'u2', sessionID: 's', role: 'user', time: { created: 4 } }),
            report('r1', 5),
            answer('a2', 'stop'),
        ];
        const interrupted: ChatMessageEntry[] = [
            entry({ id: 'u1', sessionID: 's', role: 'user', time: { created: 1 } }),
            working,
            entry({ id: 'idle1', sessionID: 's', role: 'idle', time: { created: 4 }, outcome: 'interrupted' }),
            report('r1', 5),
            answer('a2', 'stop'),
        ];

        for (const [messages, turnIds] of [[steered, ['u1', 'u2']], [interrupted, ['u1', 'r1']]] as const) {
            const model = buildTurnWindowModel([...messages]);
            expect(model.turnIds).toEqual([...turnIds]);
            expect(model.turnIds).toEqual(projectTurnRecords(attachSyntheticContext([...messages])).turns.map((turn) => turn.turnId));
        }
    });

    test('opens a wake turn after a finished reply before the first user prompt, matching projectTurnRecords', () => {
        const messages: ChatMessageEntry[] = [
            answer('a0', 'stop'),
            entry({ id: 'sys1', sessionID: 's', role: 'synthetic', time: { created: 3 }, text: 'Timer finished', description: 'Timer (10 min)' }),
            answer('a1', 'stop'),
        ];

        const model = buildTurnWindowModel(messages);

        expect(model.turnIds).toEqual(['sys1']);
        expect(model.turnMessageStartIndexes).toEqual([1]);
        expect(model.turnIds).toEqual(projectTurnRecords(messages).turns.map((turn) => turn.turnId));
    });

    test('maps assistant messages to their parent user turn', () => {
        const user = message({ id: 'u1', role: 'user' });
        const assistant = message({ id: 'a1', role: 'assistant', parentID: 'u1' });

        const model = buildTurnWindowModel([user, assistant]);

        expect(model.messageToTurnId.get('a1')).toBe('u1');
    });
});
