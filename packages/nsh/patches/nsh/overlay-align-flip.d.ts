import "nsh/base";

declare module "nsh/base" {
  interface MenuProps {
    collisionAlign?: "shift" | "flip";
  }

  interface ContextMenuProps {
    collisionAlign?: "shift" | "flip";
    anchorInset?: number | null;
  }
}
