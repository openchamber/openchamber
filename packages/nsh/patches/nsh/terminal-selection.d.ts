import "nsh/base";

declare module "nsh/base" {
  /** A cell of a `Terminal`: `line` counts from the oldest scrollback line, both from 0. */
  interface TerminalCellPosition {
    line: number;
    column: number;
  }

  /** What is selected in a `Terminal` with `cellSelection`, from the first cell to the last. */
  interface TerminalSelection {
    /** Its text, as a copy gives it. */
    text: string;
    start: TerminalCellPosition;
    end: TerminalCellPosition;
  }

  interface TerminalRef {
    selection(): Promise<TerminalSelection | null>;
    clearSelection(): void;
    selectAll(): void;
    /** Selects the word at a point of the terminal's box: whether there is one. */
    selectWordAt(x: number, y: number): Promise<boolean>;
    /** Selects from the word `selectWordAt` selected to the one at a point of the terminal's box. */
    extendSelectionTo(x: number, y: number): void;
    /** Scrolls `lines` lines: back when negative. */
    scrollLines(lines: number): void;
  }

  interface TerminalProps {
    /** Select by cell, as terminals do, in place of the platform's text selection (default false; read when the terminal is made). */
    cellSelection?: boolean;
    /** The user selected cells, or they are selected no longer: `null` for none. */
    onSelectionChange?: (event: { selection: TerminalSelection | null }) => void;
  }
}
