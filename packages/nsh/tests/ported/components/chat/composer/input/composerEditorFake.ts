import type { ComposerEditorHandle } from "../../../../../../src/ported/components/chat/composer/input/useComposerEditorState";

// A native editor handle as a ported composer editor unit fills composerRef: synchronous value and
// selection reads, edits applied at once, focus calls counted.
export class FakeComposerEditor implements ComposerEditorHandle {
    value: string;
    selection: { start: number; end: number };
    focused = 0;
    blurred = 0;
    hasFocus = false;
    inserted: string[] = [];
    replaced: Array<{ from: number; to: number; text: string }> = [];

    constructor(value = "", cursor = value.length) {
        this.value = value;
        this.selection = { start: cursor, end: cursor };
    }

    focus() { this.focused += 1; this.hasFocus = true; }
    blur() { this.blurred += 1; this.hasFocus = false; }
    isFocused() { return this.hasFocus; }
    getValue() { return this.value; }
    getSelection() { return { ...this.selection }; }
    setSelection(start: number, end = start) { this.selection = { start, end }; }
    selectAll() { this.selection = { start: 0, end: this.value.length }; }
    insertText(text: string) {
        const { start, end } = this.selection;
        this.value = this.value.slice(0, start) + text + this.value.slice(end);
        this.inserted.push(text);
        this.setSelection(start + text.length);
    }
    replaceRange(from: number, to: number, text: string, selectionStart = from + text.length, selectionEnd = selectionStart) {
        this.value = this.value.slice(0, from) + text + this.value.slice(to);
        this.replaced.push({ from, to, text });
        this.selection = { start: selectionStart, end: selectionEnd };
    }
    caretCoords() { return null; }
    getScrollDOM() { return null; }
}
