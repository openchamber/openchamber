import type { JSX } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  interface EditorCaptureLayout {
    rowStarts: readonly number[];
    rowTops: readonly number[];
    lineHeight: number;
    charWidth: number;
    size: { width: number; height: number };
    scrollTop: number;
    contentHeight: number;
  }
  interface EditorHistory {
    undo: { edits: EditorEdit[] }[];
    redo: { edits: EditorEdit[] }[];
  }
  interface EditorKeyCapture {
    id: number;
    key?: string;
    typed: boolean;
    pasted: boolean;
    value?: string;
    selections: readonly EditorSelection[];
    layout?: EditorCaptureLayout;
    history?: EditorHistory;
  }
  interface EditorKeyAnswer {
    id: number;
    handled: boolean;
    edits: EditorEdit[];
    selections: EditorSelection[];
    length: number;
    text: boolean;
    blockCaret?: number;
    blockCaretHeight?: number;
    primaryCaretOnly: boolean;
    scrollTop?: number;
    reveal: boolean;
  }
  interface EditorProps {
    captureKeys?: readonly string[];
    onKeyCapture?: (event: EditorKeyCapture) => void;
  }
  interface EditorRef {
    answerKey(answer: EditorKeyAnswer): void;
    setHistory(history: EditorHistory): void;
  }
  interface EditorClasses {
    blockCaret?: string;
  }
  interface EditorStyles {
    blockCaret?: JSX.CSSProperties;
  }
}
