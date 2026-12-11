import "nsh/base";

declare module "nsh/base" {
  /** A range of a line's characters with a background of its own (`marks`). Offsets are UTF-16 units of the line's text without its line break, as a JS string's; a tab is one. */
  export interface DiffMark {
    side: DiffSide;
    /** The line's index in the diff's text for this side, from 0. */
    line: number;
    start: number;
    /** Exclusive. */
    end: number;
    /** Tailwind classes of its text (`bg-status-warning/30`), over `color`. */
    class?: string | null;
    /** Its background, a CSS color (default the theme's selection color). */
    color?: string | null;
  }

  interface DiffViewProps {
    /** Where two overlap, the later in the list shows. */
    marks?: DiffMark[];
  }
}
