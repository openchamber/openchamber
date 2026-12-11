import "nsh/base";

declare module "nsh/base" {
  interface TerminalPalette {
    foreground: string;
    background: string;
    cursor: string;
    selection: string;
    ansi: string[];
  }

  interface TerminalProps {
    palette?: TerminalPalette | null;
    liveCursor?: boolean;
  }
}
