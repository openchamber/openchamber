import type { Modifiers } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  type TreeSelectReason = "press" | "key";
  type TreeActionReason = "doublePress" | "return" | "accessibility";

  // The CLI's declarations type these two events without `reason`, and a declaration cannot retype a prop:
  // a handler names the event's type to read it. `onAction={(event: TreeActionEvent) => ...}`.
  interface TreeSelectedChangeEvent {
    selected: string;
    reason?: TreeSelectReason;
  }
  interface TreeActionEvent {
    id: string;
    reason?: TreeActionReason;
  }

  interface TreeItem {
    /** A row to read rather than act on (a folder that could not load): keys, typeahead and presses pass over it, it is not dimmed, and the controls in it work. */
    inert?: boolean;
  }
  interface TreeEntry {
    inert: boolean;
  }
  interface TreeProps {
    /** The row of `id` was pressed, after the press's other events and before a double press's `onAction`. `clickCount` is 0 for an assistive technology's. A control in the row takes its own press. */
    onItemPress?: (event: { id: string; clickCount: number; modifiers: Modifiers }) => void;
  }
}
