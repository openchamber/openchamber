import "nsh/base";
import type { StyleProp, ViewStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewClasses {
    looseList?: string | null;
    looseListItemContent?: string | null;
  }

  interface TextViewStyles {
    looseList?: StyleProp<ViewStyle> | null;
    looseListItemContent?: StyleProp<ViewStyle> | null;
  }
}
