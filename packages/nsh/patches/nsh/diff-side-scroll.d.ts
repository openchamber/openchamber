import "nsh/base";

declare module "nsh/base" {
  interface DiffViewProps {
    onSideScroll?: (event: { offset: number; contentWidth: number; width: number }) => void;
  }

  interface DiffViewRef {
    setSideScroll(offset: number): void;
  }
}
