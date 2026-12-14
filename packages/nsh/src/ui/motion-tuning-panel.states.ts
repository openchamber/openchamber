import type { MotionTuningPanelProps } from "./motion-tuning-panel";

export type MotionTuningPanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<MotionTuningPanelProps, "initialTuning"> & { open: boolean };
};

export const MOTION_FRAME_HEIGHT = 416;

export const motionTuningPanelStates: readonly MotionTuningPanelState[] = [
  { id: "motion-tuning-panel-default", width: 304, direction: "ltr", props: { open: true } },
  { id: "motion-tuning-panel-closed", width: 304, direction: "ltr", props: { open: false } },
  { id: "motion-tuning-panel-rtl", width: 304, direction: "rtl", props: { open: true } },
  {
    id: "motion-tuning-panel-narrow",
    width: 240,
    direction: "ltr",
    props: {
      open: true,
      initialTuning: {
        springs: { popup: { duration: 0.8, bounce: 0.4 }, layout: { duration: 0.1, bounce: 0 } },
        popupExitMs: 300,
      },
    },
  },
];
