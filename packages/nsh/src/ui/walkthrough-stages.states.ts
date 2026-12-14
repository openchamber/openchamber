import type { WalkthroughStagesProps } from "./walkthrough-stages";

export type WalkthroughStagesState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<WalkthroughStagesProps, "progress">;
};

export const walkthroughStagesStates: readonly WalkthroughStagesState[] = [
  { id: "walkthrough-stages-idle", width: 320, direction: "ltr", props: { progress: { completedCount: 0, activeIndex: null, holding: false } } },
  { id: "walkthrough-stages-collecting", width: 320, direction: "ltr", props: { progress: { completedCount: 0, activeIndex: 0, holding: false } } },
  { id: "walkthrough-stages-asking", width: 320, direction: "ltr", props: { progress: { completedCount: 1, activeIndex: 1, holding: false } } },
  { id: "walkthrough-stages-assembling", width: 320, direction: "ltr", props: { progress: { completedCount: 2, activeIndex: 2, holding: false } } },
  { id: "walkthrough-stages-complete", width: 320, direction: "ltr", props: { progress: { completedCount: 3, activeIndex: null, holding: true } } },
  { id: "walkthrough-stages-completed-active", width: 320, direction: "ltr", props: { progress: { completedCount: 1, activeIndex: 0, holding: false } } },
  { id: "walkthrough-stages-narrow", width: 206, direction: "ltr", props: { progress: { completedCount: 2, activeIndex: 2, holding: true } } },
  { id: "walkthrough-stages-rtl", width: 320, direction: "rtl", props: { progress: { completedCount: 1, activeIndex: 1, holding: false } } },
];
