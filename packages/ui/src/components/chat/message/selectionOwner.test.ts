import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { answerRootOfSelection, ownedSelectionRange, ownsSelection, rangeWithinOwner } from './selectionOwner';

describe('ownsSelection', () => {
    let restore: () => void;
    beforeAll(() => {
        const win = new Window();
        const globals = { document: win.document, Element: win.Element, HTMLElement: win.HTMLElement };
        const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
        restore = () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        };
        document.body.innerHTML = `
            <div data-message-id="answer"><div id="answer" data-chat-quote-root="true" data-message-text-export-root="true">
                <div data-message-id="step"><div id="kept" data-chat-quote-root="true"><p id="note">Reading first</p></div></div>
                <p id="reply">All done</p>
                <div data-message-footer=""><span>Model name</span></div>
            </div></div>
            <div id="media"><img aria-hidden="true" src="icon.png"><img id="picture" src="picture.png" alt="Chart"></div><div id="footer"><span id="time">3:16 PM</span></div>`;
    });
    afterAll(() => restore());

    const owns = (rootId: string, textId: string): boolean => {
        const root = document.getElementById(rootId);
        const text = document.getElementById(textId);
        if (!root || !text) throw new Error('fixture element missing');
        const range = document.createRange();
        range.selectNodeContents(text);
        return ownsSelection(root, range);
    };

    test('text shown inside another message belongs to its own quote root, the rest to the answer', () => {
        expect(owns('kept', 'note')).toBe(true);
        expect(owns('answer', 'note')).toBe(false);
        expect(owns('answer', 'reply')).toBe(true);
        expect(owns('kept', 'reply')).toBe(false);
    });

    const replyTo = (endId: string, offset: number, intoText = false) => {
        const answer = document.getElementById('answer');
        const reply = document.getElementById('reply')?.firstChild;
        const endElement = document.getElementById(endId);
        const end = intoText ? endElement?.firstChild : endElement;
        if (!answer || !reply || !end) throw new Error('fixture element missing');
        const range = document.createRange();
        range.setStart(reply, 0);
        range.setEnd(end, offset);
        return { answer, range };
    };

    test('a selection that ends past the answer without taking anything there belongs to it, as a triple click does', () => {
        for (const [endId, offset] of [['media', 0], ['media', 1], ['picture', 0]] as const) {
            const { answer, range } = replyTo(endId, offset);
            expect(ownsSelection(answer, range)).toBe(true);
            expect(answerRootOfSelection(range)).toBe(answer);
        }
    });

    test('a selection that takes a following image or text does not belong to the answer', () => {
        for (const [endId, offset, intoText] of [['media', 2, false], ['footer', 0, false], ['footer', 1, false], ['time', 2, true]] as const) {
            const { answer, range } = replyTo(endId, offset, intoText);
            expect(ownsSelection(answer, range)).toBe(false);
            expect(answerRootOfSelection(range)).toBeNull();
        }
    });

    test('following text taken by a parent offset does not belong to the answer', () => {
        document.getElementById('picture')?.remove();
        expect(answerRootOfSelection(replyTo('footer', 0).range)).not.toBeNull();
        expect(answerRootOfSelection(replyTo('footer', 1).range)).toBeNull();
    });

    test('a line selected inside a rendered diff of the answer stays selected', () => {
        const answer = document.getElementById('answer');
        if (!answer) throw new Error('fixture element missing');
        const card = document.createElement('div');
        card.innerHTML = '<div data-streamdown="code-block-body" data-language="diff"><diffs-container></diffs-container></div>';
        answer.prepend(card);
        const shadow = card.querySelector('diffs-container')?.attachShadow({ mode: 'open' });
        if (!shadow) throw new Error('Expected a diff host');
        shadow.innerHTML = '<div>selected line</div><div>next line</div>';
        const range = document.createRange();
        range.setStart(shadow.childNodes[0], 0);
        range.setEnd(shadow.childNodes[1], 0);
        expect(ownedSelectionRange(answer, range, true)?.toString()).toBe('selected line');
        card.remove();
    });

    test('the quote of a triple click stops before the answer footer', () => {
        const { answer, range } = replyTo('media', 0);
        const within = rangeWithinOwner(answer, range);
        expect(within.toString().trim()).toBe('All done');
        expect(answer.contains(within.endContainer)).toBe(true);
    });
});
