export type MinDurationShineTextState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    active: boolean;
    minDurationMs?: number;
    children: string;
    title?: string;
  };
};

export const minDurationShineTextStates: readonly MinDurationShineTextState[] = [
  { id: "min-duration-shine-text-base", width: 320, direction: "ltr", props: {"active":false,"minDurationMs":42,"children":"Example content","title":"Example title"} },
  { id: "min-duration-shine-text-active", width: 320, direction: "ltr", props: {"active":true,"minDurationMs":42,"children":"Example content","title":"Example title"} },
  { id: "min-duration-shine-text-minDurationMs-zero", width: 320, direction: "ltr", props: {"active":false,"minDurationMs":0,"children":"Example content","title":"Example title"} },
  { id: "min-duration-shine-text-children-long", width: 320, direction: "ltr", props: {"active":false,"minDurationMs":42,"children":"Example content that runs long enough to wrap or truncate in a narrow frame","title":"Example title"} },
  { id: "min-duration-shine-text-title-long", width: 320, direction: "ltr", props: {"active":false,"minDurationMs":42,"children":"Example content","title":"Example title that runs long enough to wrap or truncate in a narrow frame"} },
  { id: "min-duration-shine-text-narrow", width: 160, direction: "ltr", props: {"active":false,"minDurationMs":42,"children":"Example content","title":"Example title"} },
  { id: "min-duration-shine-text-rtl", width: 320, direction: "rtl", props: {"active":false,"minDurationMs":42,"children":"Example content","title":"Example title"} },
];
