import "nsh/base";

declare module "nsh/base" {
  interface EditorLineNumberRange {
    start: number;
    end: number;
  }

  type EditorLineNumberPhase = "start" | "drag" | "end" | "clear";

  interface EditorProps {
    /** external: https://docs.rs/nsh-base/0.9.0/src/nsh_base/editor/view.rs.html
     * Inclusive, 1-based gutter range. Pass null to enable selection with no
     * selected lines. Omit to keep ordinary onLineNumberPress behavior.
     */
    lineNumberSelection?: EditorLineNumberRange | null;
    /** external: https://docs.rs/nsh-core/0.9.0/src/nsh_core/element/element_ref.rs.html
     * Write range back to lineNumberSelection. A mouse press sends start,
     * changed lines send drag, and release sends end without a synthetic click.
     * A touch tap sends end directly. Pressing the only selected line again
     * sends clear with a null range. The caret and text selection stay in place.
     */
    onLineNumberSelectionChange?: (event: {
      range: EditorLineNumberRange | null;
      phase: EditorLineNumberPhase;
    }) => void;
  }
}
