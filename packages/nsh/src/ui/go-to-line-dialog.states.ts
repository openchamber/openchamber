export type GoToLineDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  editor: boolean;
  props: {
    open: boolean;
    variant: "overlay" | "inline";
  };
};

export const GO_TO_LINE_DOCUMENT_LINES = 120;

export const goToLineDocument = Array.from(
  { length: GO_TO_LINE_DOCUMENT_LINES },
  (_, index) => `const value${index + 1} = compute(${index + 1});`,
).join("\n");

export const goToLineDialogStates: readonly GoToLineDialogState[] = [
  { id: "go-to-line-dialog-overlay", width: 480, direction: "ltr", editor: true, props: { open: true, variant: "overlay" } },
  { id: "go-to-line-dialog-overlay-closed", width: 480, direction: "ltr", editor: true, props: { open: false, variant: "overlay" } },
  { id: "go-to-line-dialog-overlay-unavailable", width: 480, direction: "ltr", editor: false, props: { open: true, variant: "overlay" } },
  { id: "go-to-line-dialog-inline", width: 480, direction: "ltr", editor: true, props: { open: true, variant: "inline" } },
  { id: "go-to-line-dialog-inline-closed", width: 480, direction: "ltr", editor: true, props: { open: false, variant: "inline" } },
  { id: "go-to-line-dialog-inline-unavailable", width: 480, direction: "ltr", editor: false, props: { open: true, variant: "inline" } },
  { id: "go-to-line-dialog-narrow", width: 240, direction: "ltr", editor: true, props: { open: true, variant: "overlay" } },
  { id: "go-to-line-dialog-rtl", width: 480, direction: "rtl", editor: true, props: { open: true, variant: "overlay" } },
];
