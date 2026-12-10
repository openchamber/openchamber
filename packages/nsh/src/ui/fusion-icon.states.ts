export type FusionIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const fusionIconStates: readonly FusionIconState[] = [
  { id: "fusion-icon-base", width: 320, direction: "ltr", props: {} },
  { id: "fusion-icon-narrow", width: 160, direction: "ltr", props: {} },
  { id: "fusion-icon-rtl", width: 320, direction: "rtl", props: {} },
];
