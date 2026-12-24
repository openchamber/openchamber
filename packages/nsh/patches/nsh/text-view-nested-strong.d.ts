import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewClasses {
    blockquoteStrong?: string | null;
    headingStrong?: string | null;
    tableHeaderStrong?: string | null;
  }

  interface TextViewStyles {
    blockquoteStrong?: StyleProp<TextStyle> | null;
    headingStrong?: StyleProp<TextStyle> | null;
    tableHeaderStrong?: StyleProp<TextStyle> | null;
  }
}
