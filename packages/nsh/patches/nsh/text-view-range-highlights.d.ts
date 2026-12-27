import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewHighlight {
    id: string;
    start: number;
    end: number;
    current?: boolean;
  }

  interface TextViewHighlightRect {
    id: string;
    left: number;
    top: number;
    width: number;
    height: number;
  }

  interface TextViewClasses {
    rangeHighlight?: string | null;
    rangeHighlightCurrent?: string | null;
  }

  interface TextViewStyles {
    rangeHighlight?: StyleProp<TextStyle> | null;
    rangeHighlightCurrent?: StyleProp<TextStyle> | null;
  }

  interface TextViewProps {
    highlights?: TextViewHighlight[];
    onHighlightsLayout?: (event: { rects: TextViewHighlightRect[] }) => void;
  }
}
