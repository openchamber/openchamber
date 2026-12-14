export type ScrollToBottomButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  workingLabel: string | null;
  canBackground: boolean;
  props: {
    visible: boolean;
    working: boolean;
  };
};

const state = (
  id: string,
  props: ScrollToBottomButtonState["props"],
  extra: { width?: number; direction?: "ltr" | "rtl"; workingLabel?: string | null; canBackground?: boolean } = {},
): ScrollToBottomButtonState => ({
  id,
  width: extra.width ?? 640,
  direction: extra.direction ?? "ltr",
  workingLabel: extra.workingLabel ?? null,
  canBackground: extra.canBackground ?? false,
  props,
});

export const scrollToBottomButtonStates: readonly ScrollToBottomButtonState[] = [
  state("scroll-bottom-idle", { visible: true, working: false }),
  state("scroll-bottom-hidden", { visible: false, working: false }),
  state("scroll-bottom-working-quiet", { visible: true, working: true }),
  state("scroll-bottom-narrow", { visible: true, working: false }, { width: 120 }),
  state("scroll-bottom-rtl", { visible: true, working: false }, { direction: "rtl" }),
];

export const SCROLL_BOTTOM_FRAME_HEIGHT = 56;
