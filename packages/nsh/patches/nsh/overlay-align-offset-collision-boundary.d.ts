import type { Edges, ViewRef } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  type SideCollision = "flip" | "shift" | "none";

  interface MenuProps {
    /** As a popup: how far it moves along the trigger's side from where `align` puts it (Base UI's and Radix's `alignOffset`): toward the end with `"start"` and `"center"`, toward the start with `"end"`. */
    alignOffset?: number;
    /** As a popup: what it does when the trigger's side has no room for it, `"flip"` (default: the other side), `"shift"` or `"none"` (Base UI's `collisionAvoidance.side`). */
    collisionSide?: SideCollision;
    /** As a popup: an element it is kept inside as well as the safe area (Base UI's and Radix's `collisionBoundary`). */
    collisionBoundary?: ViewRef | null;
    /** As a popup: the distance it keeps from each edge of the area it is kept in, instead of `margin` (Base UI's and Radix's `collisionPadding`). */
    collisionPadding?: number | Partial<Edges> | null;
  }

  interface PopoverProps {
    /** How far it moves along the trigger's side from where `align` puts it (Base UI's and Radix's `alignOffset`). */
    alignOffset?: number;
    /** An element it is kept inside as well as the safe area (Base UI's and Radix's `collisionBoundary`). */
    collisionBoundary?: ViewRef | null;
    /** The distance it keeps from each edge of the area it is kept in, instead of `margin` (Base UI's and Radix's `collisionPadding`). */
    collisionPadding?: number | Partial<Edges> | null;
  }

  interface ContextMenuProps {
    /** As a popup: how far it moves along its side from the pointer (Base UI's context menus: 2 toward the end). */
    alignOffset?: number;
    /** As a popup: what it does when there is no room below the pointer, `"flip"` (default: above it), `"shift"` (stays below and moves up into the window, as Base UI's context menus) or `"none"`. */
    collisionSide?: SideCollision;
  }

  interface SubmenuProps {
    /** As a popup: how far it moves down from where its first item is level with its row (its popup's padding and border puts its own edge level with the row, as Base UI's is). */
    alignOffset?: number;
    /** As a popup: its own classes instead of its menu's `popupClass`, as Base UI's and Radix's `SubContent` takes classes of its own. */
    popupClass?: string | null;
  }
}
