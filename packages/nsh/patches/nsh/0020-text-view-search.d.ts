import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewSearch {
    terms: string[];
    current?: number | null;
  }

  interface TextViewClasses {
    searchMatch?: string | null;
    searchMatchCurrent?: string | null;
  }

  interface TextViewStyles {
    searchMatch?: StyleProp<TextStyle> | null;
    searchMatchCurrent?: StyleProp<TextStyle> | null;
  }

  interface TextViewProps {
    search?: TextViewSearch | null;
    onSearchMatchLayout?: (event: { top: number; height: number }) => void;
  }
}
