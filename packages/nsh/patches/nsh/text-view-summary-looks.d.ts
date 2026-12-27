import "nsh/base";
import type { StyleProp, ViewStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewClasses {
    outerSummary?: string | null;
  }

  interface TextViewStyles {
    outerSummary?: StyleProp<ViewStyle> | null;
  }
}
