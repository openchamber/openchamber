import type { Point, Size } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  interface TreeRevealOptions {
    /** Where an item out of view goes (default `"nearest"`, the nearer edge). */
    position?: "nearest" | "center";
  }

  interface TreeRef {
    revealItem(id: string, options?: TreeRevealOptions): void;
    /** How far the rows are scrolled, as `onScroll` last gave it. */
    scrollOffset(): Promise<Point>;
    /** Scrolls the rows at once, as far as they go; before the tree is laid out, once it is. */
    setScrollOffset(offset: Point): void;
  }

  interface TreeProps {
    /** It scrolled, or its rows or viewport changed size; first once it is laid out. */
    onScroll?: (event: { offset: Point; contentSize: Size; layoutMeasurement: Size }) => void;
    /** Where it starts, read once. Rows not rendered yet count as `estimatedItemSize` tall. */
    initialScrollOffset?: Point | null;
    /** The height of rows not rendered yet (default 50). */
    estimatedItemSize?: number;
    /** Items whose rows stay rendered wherever it scrolls. Keep few. */
    keptItems?: string[];
    /** Whether its scroll bars show (default true). */
    scrollbar?: boolean;
    /** How its scroll bars are drawn. */
    scrollbarTheme?: ScrollbarTheme | null;
  }
}
