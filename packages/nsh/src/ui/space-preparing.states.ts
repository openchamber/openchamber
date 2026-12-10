export type SpacePreparingState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const spacePreparingStates: readonly SpacePreparingState[] = [
  { id: "space-preparing-base", width: 320, direction: "ltr", props: {} },
  { id: "space-preparing-narrow", width: 160, direction: "ltr", props: {} },
  { id: "space-preparing-rtl", width: 320, direction: "rtl", props: {} },
];
