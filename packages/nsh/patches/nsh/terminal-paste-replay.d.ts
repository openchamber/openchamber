import "nsh/base";

declare module "nsh/base" {
  /** A size in cells. */
  interface TerminalGrid {
    cols: number;
    rows: number;
  }

  interface TerminalRef {
    /** Pastes `text` as the user's own paste does: between bracketed paste's markers when the program asked for them. */
    paste(text: string): void;
    /** Starts over from `data`, a session's history, without answering the questions in it again. `size` is the one it was written at. */
    resetAndWrite(data: string, size?: TerminalGrid | null): void;
  }
}
