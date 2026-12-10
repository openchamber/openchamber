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
  }

  interface InputProps {
    decorations?: InputDecoration[];
  }
}
