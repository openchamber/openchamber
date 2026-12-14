export type DiffViewIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const diffIconStates: readonly DiffViewIconState[] = [
  { id: "diff-icon-base", width: 320, direction: "ltr", props: {} },
  { id: "diff-icon-narrow", width: 160, direction: "ltr", props: {} },
  { id: "diff-icon-rtl", width: 320, direction: "rtl", props: {} },
];
