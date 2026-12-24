import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface DiffViewClasses {
    sideOld?: string | null;
    gutterFiller?: string | null;
  }

  interface DiffViewStyles {
    sideOld?: StyleProp<TextStyle> | null;
    gutterFiller?: StyleProp<TextStyle> | null;
  }
}
