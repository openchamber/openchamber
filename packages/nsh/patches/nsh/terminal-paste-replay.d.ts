import "nsh/base";

declare module "nsh/base" {
  interface TerminalGrid {
    cols: number;
    rows: number;
  }

  interface TerminalRef {
    paste(text: string): void;
    resetAndWrite(data: string, size?: TerminalGrid | null): void;
  }
}
