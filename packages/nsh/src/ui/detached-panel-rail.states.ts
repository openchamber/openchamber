export const detachedPanelRailLocale = "fr";
export const detachedPanelRailFrame = { top: 64, start: 256, end: 16, bottom: 32, gap: 20 };
export const detachedPanelRailActions = ["show", "return"] as const;

type DetachedPanelRailState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: { horizontal: boolean };
};

export const detachedPanelRailStates: readonly DetachedPanelRailState[] = [
  { id: "detached-panel-rail-base", width: 320, height: 132, direction: "ltr", props: { horizontal: false } },
  { id: "detached-panel-rail-horizontal", width: 320, height: 44, direction: "ltr", props: { horizontal: true } },
  { id: "detached-panel-rail-narrow", width: 88, height: 44, direction: "ltr", props: { horizontal: true } },
  { id: "detached-panel-rail-rtl", width: 320, height: 44, direction: "rtl", props: { horizontal: true } },
];
