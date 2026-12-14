export type UsageProgressBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: number;
  props: {
    percent: number | null;
    tonePercent?: number | null;
    className?: string;
  };
};

export const usageProgressBarStates: readonly UsageProgressBarState[] = [
  { id: "usage-progress-bar-base", width: 320, direction: "ltr", value: 42, props: { percent: 42 } },
  { id: "usage-progress-bar-below-warning", width: 320, direction: "ltr", value: 50, props: { percent: 49.5 } },
  { id: "usage-progress-bar-warning", width: 320, direction: "ltr", value: 50, props: { percent: 50 } },
  { id: "usage-progress-bar-below-critical", width: 320, direction: "ltr", value: 80, props: { percent: 79.5 } },
  { id: "usage-progress-bar-critical", width: 320, direction: "ltr", value: 80, props: { percent: 80 } },
  { id: "usage-progress-bar-zero", width: 320, direction: "ltr", value: 0, props: { percent: 0 } },
  { id: "usage-progress-bar-full", width: 320, direction: "ltr", value: 100, props: { percent: 100 } },
  { id: "usage-progress-bar-unknown", width: 320, direction: "ltr", value: 0, props: { percent: null } },
  { id: "usage-progress-bar-below-range", width: 320, direction: "ltr", value: 0, props: { percent: -4 } },
  { id: "usage-progress-bar-above-range", width: 320, direction: "ltr", value: 100, props: { percent: 125 } },
  { id: "usage-progress-bar-infinite", width: 320, direction: "ltr", value: 0, props: { percent: Infinity } },
  { id: "usage-progress-bar-negative-infinite", width: 320, direction: "ltr", value: 0, props: { percent: -Infinity } },
  { id: "usage-progress-bar-nan", width: 320, direction: "ltr", value: 0, props: { percent: NaN } },
  { id: "usage-progress-bar-tone-zero", width: 320, direction: "ltr", value: 85, props: { percent: 85, tonePercent: 0 } },
  { id: "usage-progress-bar-tone-null", width: 320, direction: "ltr", value: 60, props: { percent: 60, tonePercent: null } },
  { id: "usage-progress-bar-narrow", width: 96, direction: "ltr", value: 15, props: { percent: 15, tonePercent: 85, className: "h-1.5" } },
  { id: "usage-progress-bar-rtl", width: 320, direction: "rtl", value: 42, props: { percent: 42 } },
];
