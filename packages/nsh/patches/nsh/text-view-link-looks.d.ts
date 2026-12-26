import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewClasses {
    appLink?: string | null;
  }

  interface TextViewStyles {
    appLink?: StyleProp<TextStyle> | null;
  }
}
