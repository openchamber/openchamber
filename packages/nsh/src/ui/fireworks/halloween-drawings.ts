import type { OrnamentDrawing } from "./ornament-drawing";

const GHOST_BODY =
  "M35.8 29C39 20 46 8.5 57 8.5C67.4 8.5 76.4 18 75.8 33L76 30.5C80.5 28.8 83 23 88.5 22C95 20 98 33 83 45C79 49 75 53 73 57C71.5 68.8 66 72 55.6 77C50 80.6 46.5 87.5 44 90.5C41 91.5 40 86 42.2 82C37 86 32 91 32.6 96C33 99.5 30 99.5 28 98.5C22 95 19 86 25 77C29 71 28 70 22 69C17 68 16 66.5 19 63.5C23 59.5 29 57 30 55C30 45 21 39 19 30C17 22 20 18.5 23.5 18.5C25 18.5 26 19 27 20.5C30 24 32.5 28.8 35.8 29Z";
const GHOST_FOLD = "M34.7 40.3C34 47 32.5 51.5 29.9 55M74.6 43.4C73.8 48 73.4 53 73 57M45.6 51.4C44.5 59 41.5 65 37 70.8M64.2 54.9C64 59.5 62 63.5 59.2 67.4";
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;

export const GHOST_VIEW_BOX = { x: 14, y: 5, width: 88, height: 97 };

export const GHOST_PATHS: OrnamentDrawing = [
  { d: GHOST_BODY, fill: "var(--surface-elevated)", stroke: "var(--surface-foreground)", strokeWidth: 3.2, join: "round", cap: "round" },
  { d: GHOST_FOLD, fill: "none", stroke: "var(--surface-foreground)", strokeWidth: 3.2, join: "round", cap: "round" },
  { d: ellipse(51, 24.3, 3.4, 4.8), fill: "var(--surface-foreground)", rotate: [[20, 51, 24.3]] },
  { d: ellipse(65.3, 25.8, 3.5, 4.9), fill: "var(--surface-foreground)" },
];

export const CANDY_VIEW_BOX = { x: 0, y: 0, width: 24, height: 24 };

export const candyPaths = (color: string): OrnamentDrawing => [
  { d: "M7.6 10.2 3.4 7.4C2.6 9.5 2.6 14.5 3.4 16.6L7.6 13.8ZM16.4 10.2 20.6 7.4C21.4 9.5 21.4 14.5 20.6 16.6L16.4 13.8Z", fill: color, opacity: 0.75 },
  { d: ellipse(12, 12, 5, 4.2), fill: color },
  { d: "M9.6 8.3 8.8 15.4M13 7.9 11.8 16.1M15.8 9.2 15 14.8", fill: "none", stroke: "var(--surface-background)", strokeOpacity: 0.55, strokeWidth: 1.3, cap: "round" },
];
