export type OpenChamberBadgeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const accountBadgesStates: readonly OpenChamberBadgeState[] = [
  { id: "account-badges-base", width: 320, direction: "ltr", props: {} },
  { id: "account-badges-narrow", width: 160, direction: "ltr", props: {} },
  { id: "account-badges-rtl", width: 320, direction: "rtl", props: {} },
];
