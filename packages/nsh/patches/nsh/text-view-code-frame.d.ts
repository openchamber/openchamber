import "nsh/base";

declare module "nsh/base" {
  interface TextViewProps {
    codeBlockHeader?: boolean;
    codeBlockLineNumbers?: boolean;
    codeBlockWrap?: boolean;
  }

  interface TextViewClasses {
    codeBlockAction?: string | null;
    codeBlockLanguage?: string | null;
    codeBlockLineNumbers?: string | null;
    codeBlockLineNumber?: string | null;
  }

  interface TextViewCodeAction {
    confirmedLabel?: string | null;
  }
}
