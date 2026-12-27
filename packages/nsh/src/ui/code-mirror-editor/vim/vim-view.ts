import { history, isolateHistory, redo, undo } from "@codemirror/commands";
import { getIndentUnit, indentUnit } from "@codemirror/language";
import type { VimKeyEvent } from "@replit/codemirror-vim";
import { SearchQuery, setSearchQuery } from "@codemirror/search";
import { ChangeSet, Compartment, countColumn, EditorSelection, EditorState, findClusterBreak, findColumn, Transaction } from "@codemirror/state";
import type { Extension, SelectionRange, Text, TransactionSpec } from "@codemirror/state";

export type VimRow = { from: number; top: number };

export type VimLayout = {
  lineHeight: number;
  charWidth: number;
  height: number;
  width: number;
  scrollTop: number;
  contentHeight: number;
  rows: readonly VimRow[];
};

export type VimPosition = { line: number; column: number };
export type VimEdit = { range: { start: VimPosition; end: VimPosition }; text: string };
export type VimHistory = { undo: { edits: VimEdit[] }[]; redo: { edits: VimEdit[] }[] };

type InputHandler = (event: VimKeyEvent | null) => void;

export type VimUpdate = {
  startState: EditorState;
  state: EditorState;
  changes: ChangeSet;
  docChanged: boolean;
  selectionSet: boolean;
  transactions: readonly Transaction[];
};

type RowBox = { from: number; to: number; top: number; bottom: number };
type VimViewOptions = {
  text: string;
  readOnly: boolean;
  history?: VimHistory;
  language: Extension | null;
  onUpdate: (update: VimUpdate) => void;
  onFocus: () => void;
};

export const positionIn = (doc: Text, at: number) => {
  const line = doc.lineAt(at);
  return { line: line.number - 1, column: at - line.from };
};

export const offsetIn = (doc: Text, { line, column }: VimPosition) => {
  const at = doc.line(Math.max(1, Math.min(doc.lines, line + 1)));
  return at.from + Math.min(column, at.length);
};

export const editsOf = (before: Text, changes: ChangeSet): VimEdit[] => {
  const edits: VimEdit[] = [];
  changes.iterChanges((from, to, _start, _end, inserted) => edits.push({ range: { start: positionIn(before, from), end: positionIn(before, to) }, text: inserted.toString() }));
  return edits;
};

const MAX_HISTORY_STEPS = 200;

const stepChanges = (doc: Text, step: readonly VimEdit[]) => {
  let changes = ChangeSet.empty(doc.length);
  let text = doc;
  for (const edit of step) {
    const from = offsetIn(text, edit.range.start);
    const change = ChangeSet.of({ from, to: Math.max(from, offsetIn(text, edit.range.end)), insert: edit.text }, text.length);
    changes = changes.compose(change);
    text = change.apply(text);
  }
  return { changes, text };
};

function withHistory(state: EditorState, { undo: undoes, redo: redoes }: VimHistory): EditorState {
  const back: ChangeSet[] = [];
  let doc = state.doc;
  for (const { edits } of undoes.slice(0, MAX_HISTORY_STEPS)) {
    const { changes, text } = stepChanges(doc, edits);
    back.push(changes.invert(doc));
    doc = text;
  }
  let filled = state.update({ changes: { from: 0, to: state.doc.length, insert: doc }, annotations: Transaction.addToHistory.of(false) }).state;
  const make = (changes: ChangeSet) => {
    filled = filled.update({ changes, annotations: isolateHistory.of("full") }).state;
  };
  back.reverse().forEach(make);
  const ahead = redoes.slice(0, MAX_HISTORY_STEPS);
  for (const { edits } of ahead) make(stepChanges(filled.doc, edits).changes);
  const target = { get state() { return filled; }, dispatch: (transaction: Transaction) => { filled = transaction.state; } };
  ahead.forEach(() => undo(target));
  return filled;
}

const stepsOf = (state: EditorState, command: typeof undo) => {
  const steps: { edits: VimEdit[] }[] = [];
  let current = state;
  const target = {
    get state() { return current; },
    dispatch: (transaction: Transaction) => {
      if (transaction.docChanged) steps.push({ edits: editsOf(current.doc, transaction.changes).reverse() });
      current = transaction.state;
    },
  };
  while (steps.length < MAX_HISTORY_STEPS && command(target)) void current;
  return steps;
};

export class VimView {
  state: EditorState;
  layout: VimLayout = { lineHeight: 20, charWidth: 8, height: 400, width: 600, scrollTop: 0, contentHeight: 0, rows: [] };
  private pending: { before: Text; changes: ChangeSet } | null = null;
  reveal = false;
  scrolledTo: number | null = null;
  textDirection = 0;
  scaleX = 1;
  scaleY = 1;
  private readOnly = new Compartment();
  private language = new Compartment();
  private handlers: { type: string; handler: InputHandler }[] = [];

  constructor(private options: VimViewOptions) {
    this.state = EditorState.create({
      doc: options.text,
      extensions: [
        history(),
        indentUnit.of("  "),
        EditorState.allowMultipleSelections.of(true),
        this.readOnly.of(EditorState.readOnly.of(options.readOnly)),
        this.language.of(options.language ?? []),
      ],
    });
    if (options.history) this.state = withHistory(this.state, options.history);
  }

  setReadOnly(readOnly: boolean) {
    this.state = this.state.update({ effects: this.readOnly.reconfigure(EditorState.readOnly.of(readOnly)) }).state;
  }

  setLanguage(language: Extension) {
    this.state = this.state.update({ effects: this.language.reconfigure(language) }).state;
  }

  history(): VimHistory {
    return { undo: stepsOf(this.state, undo), redo: stepsOf(this.state, redo) };
  }

  dispatch = (...specs: (TransactionSpec | Transaction)[]) => {
    const [first] = specs;
    const startState = this.state;
    const transaction = first instanceof Transaction ? first : startState.update(...specs.filter((spec) => !(spec instanceof Transaction)));
    this.state = transaction.state;
    if (transaction.docChanged) this.pending = { before: this.pending?.before ?? startState.doc, changes: this.pending ? this.pending.changes.compose(transaction.changes) : transaction.changes };
    if (transaction.scrollIntoView || transaction.effects.some((effect) => !effect.is(setSearchQuery))) this.reveal = true;
    this.options.onUpdate({
      startState,
      state: this.state,
      changes: transaction.changes,
      docChanged: transaction.docChanged,
      selectionSet: Boolean(transaction.selection),
      transactions: [transaction],
    });
  };

  moveCarets(direction: "left" | "right" | "up" | "down") {
    const forward = direction === "right" || direction === "down";
    const ranges = this.state.selection.ranges.map((range) => {
      if (direction === "up" || direction === "down") return this.moveVertically(range, forward);
      return range.empty ? this.moveByChar(range, forward) : EditorSelection.cursor(forward ? range.to : range.from);
    });
    this.dispatch({ selection: EditorSelection.create(ranges, this.state.selection.mainIndex), scrollIntoView: true, userEvent: "select" });
  }

  deleteAtCarets(forward: boolean) {
    const { state } = this;
    if (state.readOnly) return;
    this.dispatch(state.changeByRange((range) => {
      const [from, to] = range.empty ? [range.head, forward ? this.moveByChar(range, true).head : this.deletesBackTo(range)].sort((a, b) => a - b) : [range.from, range.to];
      return { changes: { from, to }, range: EditorSelection.cursor(from) };
    }), { scrollIntoView: true, userEvent: forward ? "delete.forward" : "delete.backward" });
  }

  private deletesBackTo(range: SelectionRange) {
    const line = this.state.doc.lineAt(range.head);
    const before = line.text.slice(0, range.head - line.from);
    if (!before || /[^ ]/.test(before)) return this.moveByChar(range, false).head;
    const unit = getIndentUnit(this.state);
    return range.head - (before.length % unit || unit);
  }

  takeChanges() {
    const { pending } = this;
    this.pending = null;
    return pending;
  }

  emit(type: "keydown" | "paste", event: VimKeyEvent | null) {
    for (const item of [...this.handlers]) if (item.type === type) item.handler(event);
  }

  focus() {
    this.options.onFocus();
  }

  measure() {}

  get defaultLineHeight() {
    return this.layout.lineHeight;
  }

  dom = Object.defineProperties({ clientHeight: 0 }, { clientHeight: { get: () => this.layout.height } });

  contentDOM = {
    blur: () => {},
    getBoundingClientRect: () => ({ left: 0, top: -this.scrollDOM.scrollTop }),
    addEventListener: (type: string, handler: InputHandler) => {
      if (!this.handlers.some((item) => item.type === type && item.handler === handler)) this.handlers.push({ type, handler });
    },
    removeEventListener: (type: string, handler: InputHandler) => {
      this.handlers = this.handlers.filter((item) => item.type !== type || item.handler !== handler);
    },
  };

  scrollDOM = this.scroller();

  private scroller() {
    const view = this;
    return {
      scrollLeft: 0,
      get scrollTop() {
        return view.scrolledTo ?? view.layout.scrollTop;
      },
      set scrollTop(top: number) {
        view.scrolledTo = Math.max(0, Math.min(top, Math.max(0, this.scrollHeight - view.layout.height)));
      },
      get scrollHeight() {
        return Math.max(view.layout.contentHeight, view.state.doc.lines * view.layout.lineHeight);
      },
      get scrollWidth() {
        return view.layout.width;
      },
      get clientHeight() {
        return view.layout.height;
      },
      get clientWidth() {
        return view.layout.width;
      },
    };
  }

  private rowIndex(pos: number) {
    const { rows } = this.layout;
    let low = 0;
    let high = rows.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (rows[middle].from <= pos) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  }

  private rowAt(pos: number): RowBox {
    const { rows, lineHeight } = this.layout;
    const line = this.state.doc.lineAt(pos);
    const index = this.rowIndex(pos);
    if (rows.length > 0 && index >= 0 && index < rows.length - 1) {
      const to = Math.min(line.to, Math.max(rows[index].from, rows[index + 1].from - 1));
      return { from: rows[index].from, to: rows[index + 1].from <= line.to ? rows[index + 1].from : to, top: rows[index].top, bottom: rows[index].top + lineHeight };
    }
    const last = rows[rows.length - 1];
    if (last && index === rows.length - 1 && last.from >= line.from) return { from: last.from, to: line.to, top: last.top, bottom: last.top + lineHeight };
    const anchor = rows.length === 0 ? null : index < 0 ? rows[0] : rows[rows.length - 1];
    const anchorLine = anchor ? this.state.doc.lineAt(Math.min(anchor.from, this.state.doc.length)).number : 1;
    const top = (anchor?.top ?? 0) + (line.number - anchorLine) * lineHeight;
    return { from: line.from, to: line.to, top, bottom: top + lineHeight };
  }

  private rowAtY(y: number): RowBox {
    const { rows, lineHeight } = this.layout;
    const { doc } = this.state;
    if (rows.length > 0 && y >= rows[0].top && y < rows[rows.length - 1].top) {
      const below = rows.findIndex((row) => row.top > y);
      return this.rowAt(Math.min(rows[below - 1].from, doc.length));
    }
    const anchor = rows.length === 0 ? { from: 0, top: 0 } : y < rows[0].top ? rows[0] : rows[rows.length - 1];
    const number = doc.lineAt(Math.min(anchor.from, doc.length)).number + Math.floor((y - anchor.top) / lineHeight);
    return this.rowAt(doc.line(Math.max(1, Math.min(doc.lines, number))).from);
  }

  private leftOf(row: RowBox, pos: number) {
    return countColumn(this.state.doc.sliceString(row.from, row.to), this.state.tabSize, pos - row.from) * this.layout.charWidth;
  }

  private posInRow(row: RowBox, left: number) {
    return row.from + findColumn(this.state.doc.sliceString(row.from, row.to), Math.max(0, Math.round(left / this.layout.charWidth)), this.state.tabSize);
  }

  coordsAtPos(pos: number) {
    const row = this.rowAt(pos);
    const left = this.leftOf(row, pos);
    const { scrollTop } = this.scrollDOM;
    return { left, right: left, top: row.top - scrollTop, bottom: row.bottom - scrollTop };
  }

  posAtCoords({ x, y }: { x: number; y: number }) {
    return this.posInRow(this.rowAtY(y + this.scrollDOM.scrollTop), x);
  }

  textDirectionAt() {
    return this.textDirection;
  }

  lineBlockAt(pos: number) {
    const line = this.state.doc.lineAt(pos);
    const { top } = this.rowAt(line.from);
    const { bottom } = this.rowAt(line.to);
    return { from: line.from, to: line.to, length: line.length, top, bottom, height: bottom - top };
  }

  moveByChar(start: SelectionRange, forward: boolean) {
    const line = this.state.doc.lineAt(start.head);
    const at = start.head - line.from;
    if (forward && at === line.length) return EditorSelection.cursor(Math.min(this.state.doc.length, start.head + 1));
    if (!forward && at === 0) return EditorSelection.cursor(Math.max(0, start.head - 1));
    return EditorSelection.cursor(line.from + findClusterBreak(line.text, at, forward));
  }

  moveToLineBoundary(start: SelectionRange, forward: boolean, includeWrap = true) {
    const row = includeWrap ? this.rowAt(start.head) : this.state.doc.lineAt(start.head);
    return EditorSelection.cursor(forward ? row.to : row.from, forward ? -1 : 1);
  }

  moveVertically(start: SelectionRange, forward: boolean, distance?: number) {
    const { doc } = this.state;
    const row = this.rowAt(start.head);
    const goal = start.goalColumn ?? this.leftOf(row, start.head);
    let target: RowBox;
    if (distance) target = this.rowAtY(Math.max(0, row.top + (forward ? distance : -distance)));
    else {
      const next = forward ? row.to + (row.to === doc.lineAt(row.from).to ? 1 : 0) : row.from - 1;
      if (next < 0 || next > doc.length) return EditorSelection.cursor(forward ? doc.length : 0, 1, undefined, goal);
      target = this.rowAt(next);
    }
    return EditorSelection.cursor(this.posInRow(target, goal), 1, undefined, goal);
  }
}

export const searchQueryOf = (update: VimUpdate): SearchQuery | null | undefined => {
  let query: SearchQuery | null | undefined;
  for (const transaction of update.transactions) {
    for (const effect of transaction.effects) {
      if (effect.is(setSearchQuery)) query = "forVim" in effect.value && effect.value.forVim ? effect.value : null;
    }
  }
  return query;
};
