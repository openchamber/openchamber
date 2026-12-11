import "nsh";

declare module "nsh" {
  interface ListProps<T> {
    /** As wide as its widest row seen (and at least as the view around it), and every row as wide as the list. For a list with `viewport="parent"` in a horizontal `Scroll`, its rows not wrapping. */
    fitWidth?: boolean;
  }
}
