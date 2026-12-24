import "nsh/base";
import type { StyleProp, ViewStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewClasses {
    tableFirstCell?: string | null;
    tableLastCell?: string | null;
  }

  interface TextViewStyles {
    tableFirstCell?: StyleProp<ViewStyle> | null;
    tableLastCell?: StyleProp<ViewStyle> | null;
  }

  interface TextViewProps {
    tableCellWrap?: boolean;
    tableFill?: boolean;
    tableBlockCells?: boolean;
    deferTableActionsWhileStreaming?: boolean;
  }
}
