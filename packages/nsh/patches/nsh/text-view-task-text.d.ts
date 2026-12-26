import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewClasses {
    orderedListItem?: string | null;
    unorderedListItem?: string | null;
    unorderedTaskText?: string | null;
    orderedTaskText?: string | null;
  }

  interface TextViewStyles {
    unorderedTaskText?: StyleProp<TextStyle> | null;
    orderedTaskText?: StyleProp<TextStyle> | null;
  }
}
