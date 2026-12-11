import "nsh";

declare module "nsh" {
  interface ListProps<T> {
    /** Items that stay rendered wherever the list scrolls, by their places among the items now: set them again when the items change. Keep few. */
    keptIndices?: number[];
  }
}
