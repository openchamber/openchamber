export type WaitingReceivedPagesBadgeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    count: number;
  };
};

export const waitingReceivedPagesBadgeStates: readonly WaitingReceivedPagesBadgeState[] = [
  { id: "waiting-received-pages-badge-base", width: 320, direction: "ltr", props: {"count":3} },
  { id: "waiting-received-pages-badge-count-zero", width: 320, direction: "ltr", props: {"count":0} },
  { id: "waiting-received-pages-badge-narrow", width: 160, direction: "ltr", props: {"count":3} },
  { id: "waiting-received-pages-badge-rtl", width: 320, direction: "rtl", props: {"count":3} },
];
