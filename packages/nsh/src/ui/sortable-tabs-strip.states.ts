export const tabStripItems = [
  { id: "first", label: "Overview", closable: false },
  { id: "second", label: "Release notes", preview: true },
  { id: "third", label: "Settings", labelFolder: "app" },
];

export const tabStripStates = [
  { id: "default", variant: "default", layoutMode: "scrollable", width: 416, height: 30 },
  { id: "pill", variant: "active-pill", layoutMode: "fit", width: 416, height: 28 },
  { id: "form", variant: "active-pill", layoutMode: "scrollable", pillSize: "form", width: 416, height: 32 },
  { id: "animated", variant: "animated", layoutMode: "fit", direction: "rtl", width: 416, height: 32 },
  { id: "overflow", variant: "default", layoutMode: "scrollable", width: 220, height: 30 },
] as const;
