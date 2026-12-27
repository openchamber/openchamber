import { redo, undo } from "@codemirror/commands";
import type { SearchQuery } from "@codemirror/search";
import { EditorSelection, Transaction } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { CodeMirror, Vim } from "@replit/codemirror-vim";
import type { CloseVimDialog, VimDialogOptions, VimKeyEvent, VimTemplate } from "@replit/codemirror-vim";

export { languageByExtension, loadLanguageByExtension } from "@/lib/codemirror/languageByExtension";
import { parseVimMappings } from "@/lib/codemirror/vimMappings";
import type { VimMapping } from "@/lib/codemirror/vimMappings";

import { promptParts, withVimDocument } from "./vim-document";
import { editsOf, offsetIn, positionIn, searchQueryOf, VimView } from "./vim-view";
import type { VimEdit, VimHistory, VimLayout, VimPosition, VimUpdate } from "./vim-view";

export type VimKey = { key: string; ctrl?: boolean; alt?: boolean; meta?: boolean; shift?: boolean };
export type VimSelection = { anchor: VimPosition; head: VimPosition };
export type VimPrompt = { prefix: string; desc: string; value: string; caret: number };
export type VimStatus = { mode: string; pending: string; prompt: VimPrompt | null; message: string | null };

export type VimAnswer = {
  handled: boolean;
  edits: VimEdit[];
  selections: VimSelection[];
  length: number;
  text: boolean;
  blockCaret?: number;
  primaryCaretOnly: boolean;
  scrollTop?: number;
  reveal: boolean;
};

type Dialog = {
  template: VimTemplate;
  prompt: VimPrompt | null;
  options: VimDialogOptions;
  callback?: (value: string) => void;
  close: CloseVimDialog;
};

export type VimSessionOptions = {
  text: string;
  readOnly: boolean;
  history?: VimHistory;
  language: Extension | null;
  onStatus: (status: VimStatus) => void;
  onHighlight: (query: SearchQuery | null) => void;
  onFocus: () => void;
  onFlush: () => void;
};

const NOTIFICATION_MS = 5000;
const KEY_CODES = new Map([["Enter", 13], ["Escape", 27]]);

const mac = () => CodeMirror.isMac;

Object.assign(CodeMirror.keys, {
  Left: (cm: CodeMirror) => cm.cm6.moveCarets("left"),
  Right: (cm: CodeMirror) => cm.cm6.moveCarets("right"),
  Up: (cm: CodeMirror) => cm.cm6.moveCarets("up"),
  Down: (cm: CodeMirror) => cm.cm6.moveCarets("down"),
  Backspace: (cm: CodeMirror) => cm.cm6.deleteAtCarets(false),
  Delete: (cm: CodeMirror) => cm.cm6.deleteAtCarets(true),
});

const INSERT_MAPPING = /^\s*i(nore)?map\b/;
let mapsInsertedText = false;
let appliedSource: string | null = null;
let appliedMappings: readonly VimMapping[] = [];

export function syncVimMappings(source: string) {
  if (source === appliedSource) return;
  for (const { lhs, context } of appliedMappings) Vim.unmap(lhs, context);
  const { mappings } = parseVimMappings(source);
  for (const { lhs, rhs, context, recursive } of mappings) {
    if (recursive) Vim.map(lhs, rhs, context);
    else Vim.noremap(lhs, rhs, context);
  }
  appliedMappings = mappings;
  appliedSource = source;
  mapsInsertedText = mappings.some(({ context }) => context === "insert");
}

type Edit = { from: number; to: number; insert: string };

const applied = (text: string, edits: readonly Edit[]) => {
  let at = 0;
  let result = "";
  for (const { from, to, insert } of edits) {
    result += text.slice(at, from) + insert;
    at = to;
  }
  return result + text.slice(at);
};

const editsAtCarets = (before: string, after: string, ranges: readonly { from: number; to: number }[], heads: readonly number[]): Edit[] | null => {
  if (ranges.length !== heads.length) return null;
  const sorted = [...heads].sort((a, b) => a - b);
  const edits: Edit[] = [];
  let shift = 0;
  let last = 0;
  for (const [index, { from, to }] of ranges.entries()) {
    const start = Math.min(from, sorted[index] - shift);
    if (start < last) return null;
    const insert = after.slice(start + shift, sorted[index]);
    edits.push({ from: start, to, insert });
    shift += insert.length - (to - start);
    last = to;
  }
  return applied(before, edits) === after ? edits : null;
};

const splitsPair = (text: string, at: number) => /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(Math.max(0, at - 1), at + 1));

const editsBetween = (before: string, after: string, ranges: readonly { from: number; to: number }[], heads: readonly number[]): Edit[] => {
  const typed = editsAtCarets(before, after, ranges, heads);
  if (typed) return typed;
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  if (splitsPair(before, start) || splitsPair(after, start)) start -= 1;
  let end = 0;
  while (end < shorter - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end += 1;
  if (splitsPair(before, before.length - end) || splitsPair(after, after.length - end)) end -= 1;
  return [{ from: start, to: before.length - end, insert: after.slice(start, after.length - end) }];
};

export class VimSession {
  readonly view: VimView;
  readonly cm: CodeMirror;
  private dialog: Dialog | null = null;
  private notification: CloseVimDialog | null = null;
  private query: SearchQuery | null = null;
  private busy = false;

  constructor(private options: VimSessionOptions) {
    this.view = new VimView({
      text: options.text,
      readOnly: options.readOnly,
      history: options.history,
      language: options.language,
      onUpdate: (update) => this.updated(update),
      onFocus: options.onFocus,
    });
    this.cm = new CodeMirror(this.view);
    this.cm.openDialog = (template, callback, dialog) => this.openDialog(template, callback, dialog ?? {});
    this.cm.openNotification = (template, dialog) => this.openNotification(template, dialog ?? {});
    Vim.enterVimMode(this.cm);
    this.cm.on("vim-command-done", () => {
      if (this.cm.state.vim) this.cm.state.vim.status = "";
      this.report();
    });
    this.cm.on("vim-mode-change", ({ mode, subMode }) => {
      const { vim } = this.cm.state;
      if (!vim) return;
      vim.mode = subMode ? `${mode} ${subMode === "linewise" ? "line" : "block"}` : mode;
      vim.status = "";
      this.report();
    });
    this.report();
  }

  history() {
    return this.view.history();
  }

  destroy() {
    this.notification?.();
    this.dialog = null;
    Vim.leaveVimMode(this.cm);
    this.options.onHighlight(null);
  }

  private run<T>(work: () => T): T {
    const outer = this.busy;
    this.busy = true;
    try {
      return withVimDocument(work);
    } finally {
      this.busy = outer;
    }
  }

  private updated(update: VimUpdate) {
    const { cm } = this;
    if (update.docChanged) cm.onChange(update);
    if (update.selectionSet) cm.onSelectionChange();
    if (cm.curOp && !cm.curOp.isVimOp) cm.onBeforeEndOperation();
    const query = searchQueryOf(update);
    if (query !== undefined) {
      this.query = query;
      this.options.onHighlight(query);
    }
    if (!this.busy && (update.docChanged || update.selectionSet)) this.options.onFlush();
  }

  holds(text: string) {
    const { doc } = this.view.state;
    return doc.length === text.length && doc.toString() === text;
  }

  sync(text: string | null, selections: readonly VimSelection[], typedSince?: number) {
    try {
      this.run(() => {
        const { state } = this.view;
        const before = state.doc.toString();
        const after = text === null || text === before ? state.doc : state.toText(text);
        const offset = (position: VimPosition) => offsetIn(after, position);
        const ranges = selections.map(({ anchor, head }) => EditorSelection.range(offset(anchor), offset(head)));
        if (ranges.length === 0 && typedSince !== undefined && state.selection.ranges.length === 1) {
          ranges.push(EditorSelection.cursor(Math.max(0, Math.min(after.length, state.selection.main.to + after.length - state.doc.length))));
        }
        const selection = ranges.length > 0 ? EditorSelection.create(ranges, ranges.length - 1) : undefined;
        const changes = after === state.doc || text === null ? undefined : editsBetween(before, text, state.selection.ranges, ranges.map(({ head }) => head));
        const annotations = typedSince === undefined ? undefined : Transaction.time.of(typedSince);
        if (changes || (selection && !selection.eq(state.selection))) this.view.dispatch({ changes, selection, annotations, userEvent: changes ? "input.type" : "select" });
      });
    } finally {
      this.view.takeChanges();
    }
  }

  key({ key, ctrl = false, alt = false, meta = false, shift = false }: VimKey, layout?: VimLayout): boolean {
    if (layout) this.view.layout = layout;
    this.view.scrolledTo = null;
    this.view.reveal = false;
    const event: VimKeyEvent = {
      key, ctrlKey: ctrl, altKey: alt, metaKey: meta, shiftKey: shift, keyCode: KEY_CODES.get(key), defaultPrevented: false,
      preventDefault() { event.defaultPrevented = true; },
      stopPropagation() {},
    };
    try {
      return this.run(() => {
        const { dialog } = this;
        if (dialog?.prompt) return this.promptKey(dialog, dialog.prompt, event);
        return this.vimKey(event) || this.undoKey(event);
      });
    } finally {
      this.report();
    }
  }

  paste(text: string): boolean {
    return this.run(() => {
      const prompt = this.dialog?.prompt;
      if (prompt) {
        this.insertInPrompt(prompt, text.replace(/\s*\n\s*/g, " "));
        this.report();
        return true;
      }
      this.view.emit("paste", null);
      this.report();
      return false;
    });
  }

  blurred() {
    if (this.dialog?.prompt && this.dialog.options.closeOnBlur !== false) this.run(() => this.dialog?.close());
  }

  leaveMode() {
    this.run(() => Vim.handleKey(this.cm, "<Esc>", "user"));
    this.report();
  }

  answer(handled: boolean): VimAnswer {
    const { state, scrolledTo, reveal } = this.view;
    const { vim, overwrite } = this.cm.state;
    const taken = this.view.takeChanges();
    const edits = taken ? editsOf(taken.before, taken.changes) : [];
    const { ranges, mainIndex } = state.selection;
    const place = (at: number) => positionIn(state.doc, at);
    const selections = [...ranges.filter((_, index) => index !== mainIndex), ranges[mainIndex]].map(({ anchor, head }) => ({ anchor: place(anchor), head: place(head) }));
    const block = !vim?.insertMode || overwrite;
    this.view.scrolledTo = null;
    this.view.reveal = false;
    return {
      handled,
      edits,
      selections,
      length: state.doc.length,
      text: Boolean(block || this.dialog?.prompt || vim?.expectLiteralNext || vim?.inputState.keyBuffer.length || mapsInsertedText),
      blockCaret: block ? this.caretPart() : undefined,
      primaryCaretOnly: Boolean(vim?.visualBlock),
      scrollTop: scrolledTo ?? undefined,
      reveal: reveal && scrolledTo === null,
    };
  }

  private undoKey({ key, ctrlKey, metaKey, altKey, shiftKey }: VimKeyEvent) {
    const mod = mac() ? metaKey && !ctrlKey : ctrlKey && !metaKey;
    const letter = key.toLowerCase();
    if (!mod || altKey || (letter !== "z" && !(letter === "y" && !mac()))) return false;
    if (shiftKey || letter === "y") redo(this.view);
    else undo(this.view);
    return true;
  }

  private vimKey(event: VimKeyEvent): boolean {
    const { cm } = this;
    CodeMirror.signal(cm, "inputEvent", Object.assign(event, { type: "keydown" }));
    this.view.emit("keydown", event);
    let { vim } = cm.state;
    if (!vim) return false;
    const key = Vim.vimKeyFromEvent(event, vim);
    CodeMirror.signal(cm, "inputEvent", { type: "handleKey", key });
    if (!key) return false;
    if (key === "<Esc>" && !vim.insertMode && !vim.visualMode && this.query) {
      const search = vim.searchState_;
      if (search) {
        cm.removeOverlay(search.getOverlay());
        search.setOverlay(null);
      }
    }
    if (key === "<C-c>" && !mac() && cm.somethingSelected()) {
      void navigator.clipboard.writeText(cm.getSelection()).catch(() => undefined);
      Vim.handleKey(cm, "<Esc>", "user");
      return true;
    }
    vim.status = (vim.status || "") + key;
    let handled = Boolean(Vim.multiSelectHandleKey(cm, key, "user"));
    vim = Vim.maybeInitVimState_(cm);
    if (!handled && vim.insertMode && cm.state.overwrite) {
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        handled = true;
        cm.overWriteSelection(event.key);
      } else if (event.key === "Backspace") {
        handled = true;
        this.view.moveCarets("left");
      }
    }
    if (handled) CodeMirror.signal(cm, "vim-keypress", key);
    return handled;
  }

  private insertInPrompt(prompt: VimPrompt, text: string) {
    prompt.value = prompt.value.slice(0, prompt.caret) + text + prompt.value.slice(prompt.caret);
    prompt.caret += text.length;
  }

  private promptKey(dialog: Dialog, prompt: VimPrompt, event: VimKeyEvent): boolean {
    const { options, close } = dialog;
    event.target = { value: prompt.value, selectionStart: prompt.caret, selectionEnd: prompt.caret };
    if (options.onKeyDown?.(event, prompt.value, close)) return true;
    if (event.key === "Enter") {
      if (prompt.prefix.startsWith(":") && INSERT_MAPPING.test(prompt.value)) mapsInsertedText = true;
      dialog.callback?.(prompt.value);
    }
    if (event.key === "Escape" || (event.key === "Enter" && options.closeOnEnter !== false)) {
      close();
      return true;
    }
    if (this.dialog !== dialog) return true;
    const before = prompt.value;
    if (!event.defaultPrevented) this.editPrompt(prompt, event);
    event.target = { value: prompt.value, selectionStart: prompt.caret, selectionEnd: prompt.caret };
    if (prompt.value !== before) options.onInput?.(event, prompt.value, close);
    options.onKeyUp?.(event, prompt.value, close);
    return true;
  }

  private editPrompt(prompt: VimPrompt, { key, ctrlKey, metaKey, altKey }: VimKeyEvent) {
    const { value, caret } = prompt;
    const wordStart = value.slice(0, caret).replace(/(\w+|[^\w\s]+)?\s*$/, "").length;
    if (key === "Backspace") {
      const from = altKey || ctrlKey ? wordStart : metaKey ? 0 : Math.max(0, caret - 1);
      prompt.value = value.slice(0, from) + value.slice(caret);
      prompt.caret = from;
    } else if (key === "Delete") prompt.value = value.slice(0, caret) + value.slice(caret + 1);
    else if (key === "ArrowLeft") prompt.caret = altKey || ctrlKey ? wordStart : metaKey ? 0 : Math.max(0, caret - 1);
    else if (key === "ArrowRight") prompt.caret = metaKey ? value.length : Math.min(value.length, caret + 1);
    else if (key === "Home") prompt.caret = 0;
    else if (key === "End") prompt.caret = value.length;
    else if (key.length === 1 && !ctrlKey && !metaKey) this.insertInPrompt(prompt, key);
  }

  private openDialog(template: VimTemplate, callback: ((value: string) => void) | undefined, options: VimDialogOptions): CloseVimDialog {
    this.notification?.();
    const parts = promptParts(template);
    const value = options.value ?? "";
    const dialog: Dialog = {
      template,
      options,
      callback,
      prompt: parts && { ...parts, value, caret: value.length },
      close: (next) => {
        if (next !== undefined) {
          if (dialog.prompt) Object.assign(dialog.prompt, { value: next, caret: next.length });
          return;
        }
        if (this.dialog !== dialog) return;
        this.dialog = null;
        options.onClose?.();
        this.report();
      },
    };
    this.dialog = dialog;
    this.report();
    return dialog.close;
  }

  private openNotification(template: VimTemplate, options: VimDialogOptions): CloseVimDialog {
    this.notification?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      clearTimeout(timer);
      if (this.notification !== close) return;
      this.notification = null;
      if (this.dialog?.template === template) this.dialog = null;
      this.report();
    };
    this.notification = close;
    this.dialog = { template, options, prompt: null, close };
    const duration = options.duration ?? NOTIFICATION_MS;
    if (duration > 0) timer = setTimeout(close, duration);
    this.report();
    return close;
  }

  private caretPart() {
    const { vim, overwrite } = this.cm.state;
    if (overwrite) return 0.2;
    return vim?.status ? 0.5 : 1;
  }

  private report() {
    const { vim } = this.cm.state;
    const prompt = this.dialog?.prompt;
    this.options.onStatus({
      mode: `--${(vim?.mode || "normal").toUpperCase()}${vim?.insertModeReturn ? "(C-O)" : ""}--`,
      pending: vim?.status ?? "",
      prompt: prompt ? { ...prompt } : null,
      message: this.dialog && !prompt ? this.dialog.template.textContent : null,
    });
  }
}
