import "nsh/base";

declare module "nsh/base" {
  interface DiffViewProps {
    numberPaddingStart?: number;
    numberPaddingEnd?: number;
    textPadding?: number;
  }

  interface DiffViewClasses {
    gutterAdded?: string | null;
    gutterDeleted?: string | null;
  }
}
