import "nsh/base";

declare module "nsh/base" {
  interface TerminalCellPosition {
    line: number;
    column: number;
  }

  interface TerminalSelection {
    text: string;
    start: TerminalCellPosition;
    end: TerminalCellPosition;
  }

  interface TerminalRef {
    selection(): Promise<TerminalSelection | null>;
    clearSelection(): void;
    selectAll(): void;
    selectWordAt(x: number, y: number): Promise<boolean>;
    extendSelectionTo(x: number, y: number): void;
    scrollLines(lines: number): void;
  }

  interface TerminalProps {
    cellSelection?: boolean;
    onSelectionChange?: (event: { selection: TerminalSelection | null }) => void;
  }
}
