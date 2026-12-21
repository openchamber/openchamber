import { describe, expect, test } from 'bun:test';

import type { Message, Part } from '@/lib/opencode/model';
import { projectTurnRecords } from './projectTurnRecords';
import { toggleFromShown, withAllStepsOpen } from './stepExpansion';
import type { TimelineEntry } from './timelineEntries';
import { deepExpansionKey } from './timelineRows';
import type { ChatMessageEntry } from './types';

const text = (id: string): Part => ({ type: 'text', id: `${id}-text`, text: 'hi', sessionID: 's', messageID: id });
const user = (id: string, at: number): ChatMessageEntry => {
    const info: Message = { id, sessionID: 's', role: 'user', time: { created: at } };
    return { info, parts: [text(id)] };
};
const entries = (): TimelineEntry[] => {
    const { turns } = projectTurnRecords([user('u1', 1), user('u2', 2)]);
    return turns.map((turn, index) => ({ kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: index === turns.length - 1 }));
};

describe('with every step kept open', () => {
    test('a turn nobody touched is open with its groups, and one the reader closed stays closed', () => {
        const shown = withAllStepsOpen(new Map([['u1', false]]), entries(), null);
        expect(shown.get('u1')).toBe(false);
        expect(shown.has(deepExpansionKey('u1'))).toBe(false);
        expect(shown.get('u2')).toBe(true);
        expect(shown.get(deepExpansionKey('u2'))).toBe(true);
    });

    test('the same turns and choices give the same map back, so rows that did not change are not drawn again', () => {
        const first = withAllStepsOpen(new Map(), entries(), null);
        expect(withAllStepsOpen(new Map(), entries(), first)).toBe(first);
        expect(withAllStepsOpen(new Map([['u1', false]]), entries(), first)).not.toBe(first);
    });

    test('a click on a turn shown open closes it, though nothing recorded it as open', () => {
        const shown = withAllStepsOpen(new Map(), entries(), null);
        expect(toggleFromShown([], shown, 'u2', undefined)).toEqual({ open: false });
        expect(toggleFromShown([], shown, 'u2', { deep: true })).toEqual({ open: false });
    });

    test('a click on a closed turn, or an explicit request, passes through', () => {
        const shown = new Map([['u1', false]]);
        expect(toggleFromShown([], shown, 'u1', undefined)).toBeUndefined();
        expect(toggleFromShown([], shown, 'u1', { deep: true })).toEqual({ deep: true });
        expect(toggleFromShown([], new Map([['u1', true]]), 'u1', { open: true })).toEqual({ open: true });
    });

    test('a turn opened plainly still goes deep on an Alt-click', () => {
        expect(toggleFromShown([], new Map([['u1', true]]), 'u1', { deep: true })).toEqual({ deep: true });
    });
});
