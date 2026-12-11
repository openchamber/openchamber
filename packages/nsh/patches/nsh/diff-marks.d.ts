import "nsh/base";

declare module "nsh/base" {
  export interface DiffMark {
    side: DiffSide;
    line: number;
    start: number;
    end: number;
    class?: string | null;
    color?: string | null;
  }

  interface DiffViewProps {
    marks?: DiffMark[];
  }
}
