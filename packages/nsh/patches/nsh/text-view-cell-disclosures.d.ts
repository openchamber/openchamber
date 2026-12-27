import type { TextViewBlock, TextViewInline } from "nsh/base";

declare module "nsh/base" {
  interface TextViewTableCell {
    content: TextViewInline[];
    children?: TextViewBlock[];
    colspan?: number;
  }
}
