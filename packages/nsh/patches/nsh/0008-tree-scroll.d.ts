import type { Point, Size } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  interface TreeRevealOptions {
    position?: "nearest" | "center";
  }

  interface TreeRef {
    revealItem(id: string, options?: TreeRevealOptions): void;
    scrollOffset(): Promise<Point>;
    setScrollOffset(offset: Point): void;
  }

  interface TreeProps {
    onScroll?: (event: { offset: Point; contentSize: Size; layoutMeasurement: Size }) => void;
    initialScrollOffset?: Point | null;
    estimatedItemSize?: number;
    keptItems?: string[];
    scrollbar?: boolean;
    scrollbarTheme?: ScrollbarTheme | null;
  }
}
