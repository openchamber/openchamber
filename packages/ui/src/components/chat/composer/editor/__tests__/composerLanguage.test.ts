import { describe, expect, test } from 'bun:test';
import { EditorState } from '@codemirror/state';
import { Direction, EditorView } from '@codemirror/view';

import { confirmMention, dismissMention } from '../../language/mentions';
import type { ComposerLanguageContext } from '../../language/tokenize';
import { composerLanguage, setLanguageContext, unlinkSessionChipBeforeCaret } from '../composerLanguage';

const context = (overrides: Partial<ComposerLanguageContext> = {}): ComposerLanguageContext => ({
    inputMode: 'normal',
    knownAgentNames: new Set(['build']),
    confirmedMentions: new Set(),
    knownSlashNames: new Set(['review']),
    knownSnippetTriggers: new Set(['sig']),
    attachmentFilenames: [],
    ...overrides,
});

const stateWith = (doc: string, ctx = context()) =>
    EditorState.create({ doc, extensions: composerLanguage(ctx) });

/** Every decorated stretch as [text, class]. */
const decorations = (state: EditorState) => {
    const found: Array<[string, string]> = [];
    const set = state.facet(EditorView.decorations)
        .map((source) => (source instanceof Function ? null : source))
        .find(Boolean);
    if (!set) return found;
    const iterator = set.iter();
    while (iterator.value) {
        found.push([state.doc.sliceString(iterator.from, iterator.to), iterator.value.spec.class ?? '']);
        iterator.next();
    }
    return found;
};

const decoratedText = (state: EditorState) => decorations(state).map(([text]) => text);

describe('composerLanguage — initial decorations', () => {
    test('decorates the references it knows about', () => {
        expect(decoratedText(stateWith('ask @build to /review'))).toEqual(['@build', '/review']);
    });

    test('leaves unknown tokens undecorated', () => {
        expect(decoratedText(stateWith('ask @stranger to /nothing'))).toEqual([]);
    });

    test('decorates markdown structure', () => {
        expect(decoratedText(stateWith('# Title'))).toEqual(['#', 'Title']);
    });

    test('plain prose gets no decorations at all', () => {
        expect(decoratedText(stateWith('just a sentence'))).toEqual([]);
    });

    test('an empty document is fine', () => {
        expect(decoratedText(stateWith(''))).toEqual([]);
    });

    test('shell mode disables the language', () => {
        expect(decoratedText(stateWith('@build /review', context({ inputMode: 'shell' }))))
            .toEqual([]);
    });

    test('decorated spans carry the shared highlight classes', () => {
        const [[, agentClass]] = decorations(stateWith('@build'));
        expect(agentClass).toContain('status-success');
    });
});

describe('composerLanguage — updates', () => {
    test('editing the document retokenizes', () => {
        const state = stateWith('hello');
        const next = state.update({
            changes: { from: 5, insert: ' @build' },
        }).state;
        expect(decoratedText(next)).toEqual(['@build']);
    });

    test('deleting a reference removes its decoration', () => {
        const state = stateWith('@build hi');
        const next = state.update({ changes: { from: 0, to: 7 } }).state;
        expect(decoratedText(next)).toEqual([]);
    });

    test('a new registry repaints without touching the document', () => {
        const state = stateWith('ask @deploy');
        expect(decoratedText(state)).toEqual([]);

        const next = state.update({
            effects: setLanguageContext.of(context({ knownAgentNames: new Set(['deploy']) })),
        }).state;
        expect(decoratedText(next)).toEqual(['@deploy']);
        expect(next.doc.toString()).toBe('ask @deploy');
    });

    test('a transaction that changes neither keeps the same decoration set', () => {
        const state = stateWith('@build');
        const next = state.update({ selection: { anchor: 0 } }).state;
        expect(decoratedText(next)).toEqual(['@build']);
    });
});

describe('composerLanguage — bidirectional technical fragments', () => {
    const isolatedText = (state: EditorState) => {
        const found: string[] = [];
        for (const source of state.facet(EditorView.bidiIsolatedRanges)) {
            if (source instanceof Function) throw new Error('Expected state-owned isolates');
            for (const cursor = source.iter(); cursor.value; cursor.next()) {
                expect(cursor.value.spec.bidiIsolate).toBe(Direction.LTR);
                found.push(state.doc.sliceString(cursor.from, cursor.to));
            }
        }
        return found;
    };

    test('keeps inline code and references intact inside Arabic prose', () => {
        const text = 'مرحبا `fn(1);` @build /review';
        const state = stateWith(text);
        expect(isolatedText(state)).toEqual(['`fn(1);`', '@build', '/review']);
        expect(state.doc.toString()).toBe(text);
    });

    test('syntax colors and nested references do not split a fenced code line', () => {
        const state = stateWith('```js\n// مرحبا @build\nconst value = 1;\n```');
        expect(isolatedText(state)).toEqual(['```js', '// مرحبا @build\nconst value = 1;', '```']);
    });

    test('removing code delimiters removes the isolation', () => {
        const state = stateWith('`مرحبا`');
        const next = state.update({ changes: [{ from: 0, to: 1 }, { from: 6, to: 7 }] }).state;
        expect(isolatedText(next)).toEqual([]);
        expect(next.doc.toString()).toBe('مرحبا');
    });

    test('shell input remains one LTR context and switching back releases it', () => {
        const text = 'echo مرحبا;';
        const state = stateWith(text, context({ inputMode: 'shell' }));
        expect(isolatedText(state)).toEqual([text]);
        const next = state.update({ effects: setLanguageContext.of(context()) }).state;
        expect(isolatedText(next)).toEqual([]);
    });

    test('selection-only transactions reuse the direction ranges', () => {
        const state = stateWith('مرحبا `fn();`');
        const next = state.update({ selection: { anchor: 3 } }).state;
        expect(next.facet(EditorView.bidiIsolatedRanges)[0]).toBe(state.facet(EditorView.bidiIsolatedRanges)[0]);
    });
});

/** Every chip replacement as [replaced text, chip label]. */
const citationChips = (state: EditorState) => {
    const found: Array<[string, string]> = [];
    for (const source of state.facet(EditorView.decorations)) {
        if (source instanceof Function) continue;
        const iterator = source.iter();
        while (iterator.value) {
            const widget = iterator.value.spec.widget;
            if (widget) found.push([state.doc.sliceString(iterator.from, iterator.to), widget.label]);
            iterator.next();
        }
    }
    return found;
};

describe('composerLanguage — attachment citations', () => {
    test('typing immediately after a page keeps only the page inside the chip', () => {
        const url = `https://relay.dev/p/rp_${'a'.repeat(32)}`;
        let state = stateWith(url, context({
            sharedPageLinks: [url],
            referenceLinkChips: new Map([[url, { label: 'Notes', title: 'Notes', iconHref: '#oc-pages' }]]),
        }));
        for (const insert of 'поможи відповісти') {
            state = state.update({ changes: { from: state.doc.length, insert }, userEvent: 'input.type' }).state;
            expect(citationChips(state)).toEqual([[url, 'Notes']]);
        }
    });

    test('draws a citation of an attached file as a chip', () => {
        const state = stateWith('see [shot@2x.png] and [notes]', context({ attachmentFilenames: ['shot@2x.png'] }));
        expect(citationChips(state)).toEqual([['[shot@2x.png]', 'shot@2x.png']]);
    });

    test('shell mode keeps citations as text', () => {
        const state = stateWith('[shot.png]', context({ inputMode: 'shell', attachmentFilenames: ['shot.png'] }));
        expect(citationChips(state)).toEqual([]);
    });

    test('keeps a token being typed as text and chips it once typing moves on', () => {
        const skills = context({ knownSkillNames: new Set(['review-pr']) });
        const typing = stateWith('run  now', skills)
            .update({ changes: { from: 4, insert: '$review-pr' }, userEvent: 'input.type' }).state;
        expect(citationChips(typing)).toEqual([]);

        const moved = typing.update({ changes: { from: 14, insert: ',' }, userEvent: 'input.type' }).state;
        expect(citationChips(moved)).toEqual([['$review-pr', 'review-pr']]);
    });

    test('chips a token that arrives whole, as from a restored draft', () => {
        const skills = context({ knownSkillNames: new Set(['review-pr']) });
        expect(citationChips(stateWith('$review-pr first', skills))).toEqual([['$review-pr', 'review-pr']]);
        expect(citationChips(stateWith('run $review-pr', skills))).toEqual([['$review-pr', 'review-pr']]);
    });

    test('a skill name after a slash is not a skill', () => {
        const skills = context({ knownSkillNames: new Set(['review-pr']) });
        const state = stateWith('/review-pr now', skills);
        expect(citationChips(state)).toEqual([]);
        expect(decoratedText(state)).toEqual([]);
    });

    test('chips file and agent mentions and snippets; commands keep their color only', () => {
        const state = stateWith(
            'ask @build about @docs/README.md with #sig then /review x',
            context({ confirmedMentions: new Set(['docs/README.md']) }),
        );
        expect(citationChips(state)).toEqual([
            ['@build', 'build'],
            ['@docs/README.md', 'README.md'],
            ['#sig', 'sig'],
        ]);
    });

    test('looks up each reference once per edit for both its highlight and chip', () => {
        class Registry extends Set<string> {
            reads = 0;
            override has(name: string) {
                this.reads++;
                return super.has(name);
            }
        }
        const agents = new Registry(['build']);
        const skills = new Registry(['review']);
        const snippets = new Registry(['sig']);
        let state = stateWith('', context({
            knownAgentNames: agents, knownSkillNames: skills, knownSnippetTriggers: snippets,
        }));
        for (const [index, insert] of ['@build $review #sig ', 'x'].entries()) {
            state = state.update({ changes: { from: state.doc.length, insert }, userEvent: 'input.type' }).state;
            expect(decoratedText(state)).toEqual(['@build', '$review', '#sig']);
            expect(citationChips(state)).toEqual([['@build', 'build'], ['$review', 'review'], ['#sig', 'sig']]);
            expect([agents.reads, skills.reads, snippets.reads]).toEqual([index + 1, index + 1, index + 1]);
        }
    });

    test('a path becomes a chip when a check confirms it, and text again when dismissed', () => {
        const mentions = new Set<string>();
        const ctx = context({ confirmedMentions: mentions });
        const unchecked = stateWith('see @types/node now', ctx);
        expect(citationChips(unchecked)).toEqual([]);

        confirmMention('types/node', mentions);
        const checked = unchecked.update({ effects: setLanguageContext.of({ ...ctx, confirmedMentionsRevision: 1 }) }).state;
        expect(citationChips(checked)).toEqual([['@types/node', 'node']]);

        dismissMention('types/node', mentions);
        const dismissed = checked.update({ effects: setLanguageContext.of(ctx) }).state;
        expect(citationChips(dismissed)).toEqual([]);
        expect(dismissed.doc.toString()).toBe('see @types/node now');
    });

    test('draws a citation as a chip while its file is still attaching', () => {
        const pending = new Set<string>();
        const base = stateWith('', context({ pendingAttachmentFilenames: pending }));
        pending.add('image-1.png');
        const next = base.update({ changes: { from: 0, insert: '[image-1.png] ' } }).state;
        expect(citationChips(next)).toEqual([['[image-1.png]', 'image-1.png']]);
    });

    test('draws a mentioned session or message link as a chip once resolved; others stay text', () => {
        const chips = new Map([
            ['ses_a:', { label: 'Tweet writing', title: 'Tweet writing', iconHref: '#oc-chat-3' }],
            ['ses_a:msg_1', { label: 'Draft three', title: 'Tweet writing: Draft three', iconHref: '#oc-double-quotes-l' }],
        ]);
        const state = stateWith(
            'see openchamber://session/ses_a, then https://chamber.example/?session=ses_a&message=msg_1 and openchamber://session/ses_b',
            context({ sessionLinkChips: chips, sessionLinkOrigins: ['https://chamber.example'] }),
        );
        expect(citationChips(state)).toEqual([
            ['openchamber://session/ses_a', 'Tweet writing'],
            ['https://chamber.example/?session=ses_a&message=msg_1', 'Draft three'],
        ]);
    });

    test('Backspace after a session chip turns it into its id; the next Backspace deletes a character', () => {
        const chips = new Map([
            ['ses_a:', { label: 'Tweet writing', title: 'Tweet writing', iconHref: '#oc-chat-3' }],
            ['ses_a:msg_1', { label: 'Draft three', title: 'Draft three', iconHref: '#oc-double-quotes-l' }],
        ]);
        const doc = 'see openchamber://session/ses_a now openchamber://session/ses_a?message=msg_1';
        const ctx = context({ sessionLinkChips: chips });
        let state = stateWith(doc, ctx);
        const backspaceAt = (anchor: number, head = anchor) => {
            state = state.update({ selection: { anchor, head } }).state;
            return unlinkSessionChipBeforeCaret({ state, dispatch: (transaction) => { state = transaction.state; } });
        };

        expect(backspaceAt('see openchamber://session/ses_a'.length)).toBe(true);
        expect(state.doc.toString()).toBe('see ses_a now openchamber://session/ses_a?message=msg_1');
        expect(state.selection.main.head).toBe('see ses_a'.length);
        expect(citationChips(state).map(([, label]) => label)).toEqual(['Draft three']);
        expect(backspaceAt('see ses_a'.length)).toBe(false);

        expect(backspaceAt(state.doc.length)).toBe(false);
        expect(backspaceAt(4, 'see ses_a'.length)).toBe(false);
    });

    test('keeps a chip and the punctuation typed after it on one line, outside the chip', () => {
        const state = stateWith('ask @build, then @build now', context());
        const glued: string[] = [];
        for (const source of state.facet(EditorView.outerDecorations)) {
            const set = source instanceof Function ? null : source;
            const iterator = set?.iter();
            while (iterator?.value) {
                if (iterator.value.spec.attributes?.style === 'white-space: nowrap') glued.push(state.doc.sliceString(iterator.from, iterator.to));
                iterator.next();
            }
        }
        expect(glued).toEqual(['@build,']);
        expect(citationChips(state).map(([text]) => text)).toEqual(['@build', '@build']);
    });
});
