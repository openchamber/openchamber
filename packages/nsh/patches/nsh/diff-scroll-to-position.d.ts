import "nsh/base";

declare module "nsh/base" {
  export interface DiffPosition {
    side: DiffSide;
    line: number;
    column?: number;
    endColumn?: number | null;
  }

  export interface DiffScrollOptions {
    align?: ScrollAlignment;
  }

  interface DiffViewRef {
    scrollToPosition(position: DiffPosition, options?: DiffScrollOptions | null): Promise<number | null>;
  }
}
