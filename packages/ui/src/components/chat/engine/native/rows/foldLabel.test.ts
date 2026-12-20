import { describe, expect, test } from 'bun:test';
import { formatTemplate } from '@/lib/i18n/format';
import type { I18nKey } from '@/lib/i18n';
import { dict as ar } from '@/lib/i18n/messages/ar';
import { dict as en } from '@/lib/i18n/messages/en';
import { dict as uk } from '@/lib/i18n/messages/uk';
import { countIn, diffFoldLabel, sharedStart, type FoldClause } from './foldLabel';

type Dictionary = Record<I18nKey, string>;

const phrase = (dictionary: Dictionary, id: string, key: I18nKey, count: number | null, lead = ''): FoldClause => {
    const template = dictionary[key];
    const text = count === null ? template : formatTemplate(template, { count });
    const found = count === null ? null : countIn(template, text, count);
    return { id, lead, text, frame: '', counts: found ? [found] : [] };
};

const commands = (dictionary: Dictionary, count: number, lead = ''): FoldClause => (
    phrase(dictionary, 'commands', count === 1 ? 'chat.liveActivity.ranCommand' : 'chat.liveActivity.ranCommands', count, lead)
);
const explored = (dictionary: Dictionary, lead = ''): FoldClause => phrase(dictionary, 'explored', 'chat.liveActivity.explored', null, lead);
const searched = (dictionary: Dictionary, lead = ''): FoldClause => phrase(dictionary, 'researched', 'chat.liveActivity.researched', null, lead);
const steps = (dictionary: Dictionary, count: number): FoldClause => (
    phrase(dictionary, 'steps', count === 1 ? 'chat.activityGroup.step' : 'chat.activityGroup.steps', count)
);
const title = (id: string, text: string): FoldClause => ({ id, lead: '', text, frame: '', counts: [] });
const diff = (added: number, removed: number): FoldClause => ({
    id: 'diff', lead: '', text: `+${added} −${removed}`, frame: '+−',
    counts: [{ prefix: '', value: added, suffix: '' }, { prefix: '', value: removed, suffix: '' }],
});

describe('the parts of a fold label that change between two updates', () => {
    test('an unchanged label changes nothing', () => {
        expect(diffFoldLabel([commands(en, 2), explored(en, ' · ')], [commands(en, 2), explored(en, ' · ')])).toEqual({ kind: 'none' });
    });

    test('a count that grows rolls only its changed digit and dissolves the plural suffix', () => {
        expect(diffFoldLabel([commands(en, 1)], [commands(en, 2)])).toEqual({
            kind: 'clauses',
            clauses: [{ kind: 'count', id: 'commands', lead: 'same', counts: [{ slot: 0, rising: true, digits: [{ position: 0, from: 1, to: 2 }], suffix: true }] }],
            exits: [],
        });
        const change = diffFoldLabel([commands(en, 12)], [commands(en, 13)]);
        expect(change.kind === 'clauses' && change.clauses[0]).toEqual({
            kind: 'count', id: 'commands', lead: 'same', counts: [{ slot: 0, rising: true, digits: [{ position: 0, from: 2, to: 3 }], suffix: false }],
        });
    });

    test('a carry rolls each digit on its own and adds the new leading digit', () => {
        const change = diffFoldLabel([commands(en, 9)], [commands(en, 10)]);
        expect(change.kind === 'clauses' && change.clauses[0]).toEqual({
            kind: 'count', id: 'commands', lead: 'same',
            counts: [{ slot: 0, rising: true, digits: [{ position: 0, from: 9, to: 0 }, { position: 1, from: null, to: 1 }], suffix: false }],
        });
        const down = diffFoldLabel([commands(en, 100)], [commands(en, 99)]);
        expect(down.kind === 'clauses' && down.clauses[0]).toEqual({
            kind: 'count', id: 'commands', lead: 'same',
            counts: [{ slot: 0, rising: false, digits: [{ position: 0, from: 0, to: 9 }, { position: 1, from: 0, to: 9 }, { position: 2, from: 1, to: null }], suffix: false }],
        });
    });

    test('the diff counts roll per slot inside one clause', () => {
        const change = diffFoldLabel([title('files', 'Changed 1 file'), diff(3, 1)], [title('files', 'Changed 1 file'), diff(5, 1)]);
        expect(change.kind === 'clauses' && change.clauses[1]).toEqual({
            kind: 'count', id: 'diff', lead: 'same', counts: [{ slot: 0, rising: true, digits: [{ position: 0, from: 3, to: 5 }], suffix: false }],
        });
    });

    test('a new trailing clause enters and an earlier one keeps its words', () => {
        expect(diffFoldLabel([commands(en, 1)], [commands(en, 1), searched(en, ' · ')])).toEqual({
            kind: 'clauses',
            clauses: [{ kind: 'same', id: 'commands', lead: 'same' }, { kind: 'enter', id: 'researched' }],
            exits: [],
        });
    });

    test('a clause that enters in front hands the following clause a separator', () => {
        expect(diffFoldLabel([explored(en)], [commands(en, 1), explored(en, ' · ')])).toEqual({
            kind: 'clauses',
            clauses: [{ kind: 'enter', id: 'commands' }, { kind: 'same', id: 'explored', lead: 'enter' }],
            exits: [],
        });
    });

    test('a clause that disappears leaves at its place between the clauses around it', () => {
        expect(diffFoldLabel(
            [commands(en, 2), explored(en, ' · '), searched(en, ' · ')],
            [commands(en, 2), searched(en, ' · ')],
        )).toEqual({
            kind: 'clauses',
            clauses: [{ kind: 'same', id: 'commands', lead: 'same' }, { kind: 'same', id: 'researched', lead: 'same' }],
            exits: [{ id: 'explored', after: 'commands', before: 'researched' }],
        });
    });

    test('new words at the head of the label cross-fade the whole label', () => {
        expect(diffFoldLabel([title('working', en['chat.liveActivity.working'])], [title('worked', 'Worked ·'), commands(en, 2, ' · ')])).toEqual({ kind: 'whole' });
        expect(diffFoldLabel([steps(en, 2)], [commands(en, 1)])).toEqual({ kind: 'whole' });
    });

    test('a translation whose plural moves the count changes the clause words, not its digits', () => {
        expect(diffFoldLabel([explored(uk), commands(uk, 1, ' · ')], [explored(uk), commands(uk, 2, ' · ')])).toEqual({
            kind: 'clauses',
            clauses: [{ kind: 'same', id: 'explored', lead: 'same' }, { kind: 'word', id: 'commands', from: 'commands' }],
            exits: [],
        });
        expect(diffFoldLabel([explored(uk), commands(uk, 2, ' · ')], [explored(uk), commands(uk, 3, ' · ')])).toEqual({
            kind: 'clauses',
            clauses: [
                { kind: 'same', id: 'explored', lead: 'same' },
                { kind: 'count', id: 'commands', lead: 'same', counts: [{ slot: 0, rising: true, digits: [{ position: 0, from: 2, to: 3 }], suffix: false }] },
            ],
            exits: [],
        });
    });

    test('a right-to-left translation is split by its template, not by its letters', () => {
        const clause = commands(ar, 3);
        expect(clause.counts).toEqual([{ prefix: 'تشغيل ', value: 3, suffix: ' أوامر' }]);
        expect(countIn('{count} and {count}', '1 and 1', 1)).toBeNull();
        expect(countIn('Ran {count} commands', 'Ran 3 commands', 4)).toBeNull();
    });

    test('a plural dissolves only its new ending, and a whole word where letters join', () => {
        expect(' commands'.slice(sharedStart(' command', ' commands'))).toBe('s');
        expect(' commands'.slice(sharedStart(' commands', ' commands'))).toBe('');
        const [one, many] = [ar['chat.liveActivity.changedFile'], ar['chat.liveActivity.changedFiles']].map((template) => template.split('{count}')[1]);
        expect(many.slice(sharedStart(one, many))).toBe('ملفات');
        expect(sharedStart('', 'x')).toBe(0);
    });
});
