import { EditorState, StateEffect, StateField, type Extension, type Transaction } from '@codemirror/state';

export const markLinkEnd = StateEffect.define<number>();

const PUNCTUATION_ONLY = /^[\]}.,;:!?]*$/;
const JOINS_LINK = /^(?:[^\s\])}.,;:!?]|[\]}.,;:!?]+[^\s<>()"'`\]}.,;:!?])/;

const textAfterLink = (transaction: Transaction, position: number): string | null => {
    const { empty, head } = transaction.newSelection.main;
    if (!empty || head < position) return null;
    let linkChanged = false;
    transaction.changes.iterChangedRanges((from) => {
        if (from < position) linkChanged = true;
    });
    return linkChanged ? null : transaction.newDoc.sliceString(position, head);
};

const linkEndField = StateField.define<number | null>({
    create: () => null,
    update: (position, transaction) => {
        for (const effect of transaction.effects) {
            if (effect.is(markLinkEnd)) return effect.value;
        }
        if (position === null) return null;
        const typed = textAfterLink(transaction, position);
        return typed !== null && PUNCTUATION_ONLY.test(typed) ? position : null;
    },
});

export const linkEndSeparator: Extension = [
    linkEndField,
    EditorState.transactionFilter.of((transaction) => {
        const position = transaction.startState.field(linkEndField);
        if (position === null || !transaction.docChanged || !transaction.isUserEvent('input')) return transaction;
        const typed = textAfterLink(transaction, position);
        return typed !== null && JOINS_LINK.test(typed)
            ? [transaction, { changes: { from: position, insert: ' ' }, sequential: true }]
            : transaction;
    }),
];
