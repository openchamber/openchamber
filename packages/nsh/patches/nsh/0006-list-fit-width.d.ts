import "nsh";

declare module "nsh" {
  interface ListProps<T> {
    /** As wide as its widest row seen, and every row as wide as the list. For a list with `viewport="parent"` in a horizontal `Scroll`; give it `min-w-full shrink-0`, and rows that do not wrap. */
    fitWidth?: boolean;
  }
}
