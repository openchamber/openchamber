import type { Bounds } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  interface InputDecoration {
    start: number;
    end: number;
    color?: string;
    backgroundColor?: string;
    borderColor?: string;
    borderRadius?: number;
    height?: number;
    fontWeight?: number | "normal" | "bold";
    fontStyle?: "normal" | "italic";
    fontScale?: number;
    spaceAfter?: number;
    icon?: string;
    iconColor?: string;
    iconInset?: number;
    iconSize?: number;
    label?: string;
    labelInset?: number;
    underline?: boolean;
    strikethrough?: boolean;
    hidden?: boolean;
    collapsed?: boolean;
    atomic?: boolean;
    block?: boolean;
    key?: string;
    cursor?: "pointer";
    borderStyle?: "solid" | "dashed";
    margin?: number;
    maxWidth?: number;
    iconOriginal?: boolean;
    ltr?: boolean;
  }

  interface DecorationPressEvent {
    key: string;
    start: number;
    end: number;
    bounds: Bounds;
    pageBounds: Bounds;
    clicks: number;
    control: boolean;
    alt: boolean;
    shift: boolean;
    platform: boolean;
  }

  interface DecorationHoverEvent {
    key: string | null;
    start?: number;
    end?: number;
    bounds?: Bounds;
    pageBounds?: Bounds;
  }

  interface InputProps {
    caretScale?: number;
    decorations?: InputDecoration[];
    onDecorationPress?: (event: DecorationPressEvent) => void;
    onDecorationHover?: (event: DecorationHoverEvent) => void;
  }
}
