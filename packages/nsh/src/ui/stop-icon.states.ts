export type StopIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const stopIconStates: readonly StopIconState[] = [
  { id: "stop-icon-base", width: 320, direction: "ltr", props: {} },
  { id: "stop-icon-narrow", width: 160, direction: "ltr", props: {} },
  { id: "stop-icon-rtl", width: 320, direction: "rtl", props: {} },
];
