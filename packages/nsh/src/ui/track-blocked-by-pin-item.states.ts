export type TrackBlockedByPinItemState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    touch: boolean;
  };
};

export const trackBlockedByPinItemFixtureLocale = "uk";

export const trackBlockedByPinItemStates: readonly TrackBlockedByPinItemState[] = [
  { id: "track-blocked-by-pin-item-base", width: 320, direction: "ltr", props: { touch: false } },
  { id: "track-blocked-by-pin-item-touch", width: 320, direction: "ltr", props: { touch: true } },
  { id: "track-blocked-by-pin-item-narrow", width: 240, direction: "ltr", props: { touch: true } },
  { id: "track-blocked-by-pin-item-rtl", width: 320, direction: "rtl", props: { touch: true } },
];
