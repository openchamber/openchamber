import "nsh/base";

declare module "nsh/base" {
  interface TreeProps {
    /** Rows longer than the tree scroll sideways. Their content must not wrap nor shrink. Read when the tree is made. */
    horizontalScroll?: boolean;
  }
}
