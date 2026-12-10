export type DeclinePageButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    disabled: boolean;
  };
};

export const declinePageButtonStates: readonly DeclinePageButtonState[] = [
  { id: "decline-page-button-base", width: 320, direction: "ltr", props: {"disabled":false} },
  { id: "decline-page-button-disabled", width: 320, direction: "ltr", props: {"disabled":true} },
  { id: "decline-page-button-narrow", width: 160, direction: "ltr", props: {"disabled":false} },
  { id: "decline-page-button-rtl", width: 320, direction: "rtl", props: {"disabled":false} },
];
