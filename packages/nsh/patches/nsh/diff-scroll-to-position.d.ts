import "nsh/base";

declare module "nsh/base" {
  /** Characters of a line (`scrollToPosition`). Columns are UTF-16 units of the line's text, as a JS string's; a tab is one. */
  export interface DiffPosition {
    side: DiffSide;
    /** The line's index in the diff's text for this side, from 0. */
    line: number;
    /** The first character (default the line's first). */
    column?: number;
    /** The character after the last (default that after `column`'s). */
    endColumn?: number | null;
  }

  export interface DiffScrollOptions {
    /** Where the line goes vertically (default `"start"`). */
    align?: ScrollAlignment;
  }

  interface DiffViewRef {
    /** Scrolls the characters into view at once, in the view and in every scroll view around it (a `List` around it stays), sideways too, opening what hides their line. The top of the line among the rows, or `null` while it does not show yet: call again once the rows just opened are laid out. */
    scrollToPosition(position: DiffPosition, options?: DiffScrollOptions | null): Promise<number | null>;
  }
}
