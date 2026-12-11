import type { Modifiers } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  type TreeSelectReason = "press" | "key";
  type TreeActionReason = "doublePress" | "return" | "accessibility";

  interface TreeSelectedChangeEvent {
    selected: string;
    reason?: TreeSelectReason;
  }
  interface TreeActionEvent {
    id: string;
    reason?: TreeActionReason;
  }

  interface TreeItem {
    inert?: boolean;
  }
  interface TreeEntry {
    inert: boolean;
  }
  interface TreeProps {
    onItemPress?: (event: { id: string; clickCount: number; modifiers: Modifiers }) => void;
  }
}
