export type ArrowsMergeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const arrowsMergeStates: readonly ArrowsMergeState[] = [
  { id: "arrows-merge-base", width: 320, direction: "ltr", props: {} },
  { id: "arrows-merge-narrow", width: 160, direction: "ltr", props: {} },
  { id: "arrows-merge-rtl", width: 320, direction: "rtl", props: {} },
];
