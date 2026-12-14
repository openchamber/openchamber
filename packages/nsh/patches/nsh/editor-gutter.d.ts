import "nsh/base";

declare module "nsh/base" {
  interface EditorProps {
    /** Reserve the Git change marks' lane after the line numbers. */
    fileChangeGutter?: boolean;
    /** external: https://docs.rs/nsh-base/0.9.0/src/nsh_base/editor/view.rs.html
     * Minimum width of the line number column in points, including 8 points of padding on
     * each side of the number. Long numbers can make it wider. The outer gutter padding
     * and fold column are separate. Omit for the unpadded width of at least two digits.
     */
    lineNumberMinWidth?: number | null;
    /** external: https://docs.rs/nsh-base/0.9.0/src/nsh_base/editor/view.rs.html
     * Fold column width in points when folding is enabled. Defaults to the editor's line
     * height. It sets the reserved width and the pointer target. `styles.foldMarker.width`
     * only changes the painted marker's box and does not change the lane or pointer target.
     * Set `styles.gutter.paddingRight` for end padding and `styles.gutter.borderRightWidth`
     * and `styles.gutter.borderRightColor` for the divider; these are outside the lane.
     */
    foldGutterWidth?: number | null;
  }
}
