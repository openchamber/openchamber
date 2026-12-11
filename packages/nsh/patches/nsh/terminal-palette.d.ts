import "nsh/base";

declare module "nsh/base" {
  /** The colors of a `Terminal` (its `palette`), as CSS colors. */
  interface TerminalPalette {
    /** The default text color. */
    foreground: string;
    /** The default background, as the program is told and where colors are swapped. */
    background: string;
    cursor: string;
    selection: string;
    /** The 16 ANSI colors: black, red, green, yellow, blue, magenta, cyan and white, then their bright ones. Any left out stay NSH's. */
    ansi: string[];
  }

  interface TerminalProps {
    /** The colors it draws with. The view's background stays its `class` and `style`. */
    palette?: TerminalPalette | null;
    /** Blink the cursor while the terminal has the focus and draw it hollow while it has not (default false). */
    liveCursor?: boolean;
  }
}
