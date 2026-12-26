import "nsh/base";
import type { JSX } from "nsh";

declare module "nsh/base" {
  interface TextViewCodeBlockSlot {
    key: string;
    language?: string | null;
    code: string;
  }

  interface TextViewProps {
    renderCodeBlockBeforeActions?: (block: TextViewCodeBlockSlot) => JSX.Element;
    renderCodeBlockBelow?: (block: TextViewCodeBlockSlot) => JSX.Element;
    codeBlockSlotLanguages?: string[];
  }
}
