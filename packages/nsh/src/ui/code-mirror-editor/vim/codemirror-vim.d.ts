import type { SearchQuery } from "@codemirror/search";

import type { VimUpdate, VimView } from "./vim-view";

type VimState = {
  insertMode: boolean;
  visualMode: boolean;
  visualBlock: boolean;
  insertModeReturn: boolean;
  expectLiteralNext?: boolean;
  status: string;
  mode?: string;
  inputState: { keyBuffer: string[] };
  searchState_?: { getOverlay(): SearchQuery | null; setOverlay(overlay: SearchQuery | null): void };
};

type VimContext = "normal" | "insert" | "visual" | "operatorPending";

export type VimTemplate = { textContent: string };

export type VimKeyEvent = {
  key: string;
  keyCode?: number;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target?: { value: string; selectionStart: number; selectionEnd: number };
  preventDefault(): void;
  stopPropagation(): void;
};

type VimInputEvent = string | VimKeyEvent | { type: string; key?: string };

export type VimDialogOptions = {
  value?: string;
  duration?: number;
  selectValueOnOpen?: boolean;
  closeOnEnter?: boolean;
  closeOnBlur?: boolean;
  onInput?: (event: VimKeyEvent, value: string, close: CloseVimDialog) => void;
  onKeyDown?: (event: VimKeyEvent, value: string, close: CloseVimDialog) => boolean | void;
  onKeyUp?: (event: VimKeyEvent, value: string, close: CloseVimDialog) => void;
  onClose?: () => void;
};

export type CloseVimDialog = (value?: string) => void;

export class CodeMirror {
  constructor(view: VimView);
  static isMac: boolean;
  static keys: { [name: string]: (cm: CodeMirror) => void };
  static commands: { [name: string]: ((cm: CodeMirror) => void) | undefined };
  static signal(target: CodeMirror, type: string, event?: VimInputEvent): void;
  cm6: VimView;
  state: { vim?: VimState; vimPlugin?: object; overwrite?: boolean };
  curOp: { isVimOp?: boolean } | null;
  on(type: string, handler: (event: { mode: string; subMode?: string }) => void): void;
  onChange(update: VimUpdate): void;
  onSelectionChange(): void;
  onBeforeEndOperation(): void;
  operation(run: () => void): void;
  somethingSelected(): boolean;
  getSelection(): string;
  overWriteSelection(text: string): void;
  removeOverlay(overlay: SearchQuery | null): void;
  openDialog(template: VimTemplate, callback: ((value: string) => void) | undefined, options?: VimDialogOptions): CloseVimDialog;
  openNotification(template: VimTemplate, options?: VimDialogOptions): CloseVimDialog;
}

export const Vim: {
  enterVimMode(cm: CodeMirror): void;
  leaveVimMode(cm: CodeMirror): void;
  vimKeyFromEvent(event: VimKeyEvent, vim?: VimState): string | undefined;
  handleKey(cm: CodeMirror, key: string, origin: string): boolean | undefined;
  multiSelectHandleKey(cm: CodeMirror, key: string, origin: string): boolean | undefined;
  maybeInitVimState_(cm: CodeMirror): VimState;
  map(lhs: string, rhs: string, context: VimContext): void;
  noremap(lhs: string, rhs: string, context: VimContext): void;
  unmap(lhs: string, context: VimContext): boolean;
};
