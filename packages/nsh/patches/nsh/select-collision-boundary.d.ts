import type { Edges, ViewRef } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  interface SelectProps {
    collisionBoundary?: ViewRef | null;
    collisionPadding?: number | Partial<Edges> | null;
  }

  interface SubmenuProps {
    collisionBoundary?: ViewRef | null;
    collisionPadding?: number | Partial<Edges> | null;
  }
}
