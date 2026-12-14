export type ContextZoneWindowButtonsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    expandable: boolean;
    expanded: boolean;
  };
};

export const contextZoneWindowButtonsLocale = "ar";

export const contextZoneWindowButtonsStates: readonly ContextZoneWindowButtonsState[] = [
  { id: "context-zone-window-buttons-base", width: 320, direction: "ltr", props: { expandable: true, expanded: false } },
  { id: "context-zone-window-buttons-expanded", width: 320, direction: "ltr", props: { expandable: true, expanded: true } },
  { id: "context-zone-window-buttons-fixed", width: 320, direction: "ltr", props: { expandable: false, expanded: false } },
  { id: "context-zone-window-buttons-narrow", width: 64, direction: "ltr", props: { expandable: true, expanded: false } },
  { id: "context-zone-window-buttons-rtl", width: 320, direction: "rtl", props: { expandable: true, expanded: false } },
];
