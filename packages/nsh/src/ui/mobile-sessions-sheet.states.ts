export const mobileSessionsStates = ["sidebar", "drawer", "closed", "empty", "single", "time", "footer", "no-updates", "rtl"] as const;
export type MobileSessionsState = typeof mobileSessionsStates[number];
export const mobileProjects = [
  { id: "fixture-a", path: "/fixture/alpha", label: "Alpha" },
  { id: "fixture-b", path: "/fixture/beta", label: "Проєкт із довгою назвою для вузької бічної панелі" },
];
export const sheetProjects = (state: MobileSessionsState) => state === "empty" ? [] : state === "single" ? mobileProjects.slice(0, 1) : mobileProjects;
export const sheetVariant = (state: MobileSessionsState) => state === "drawer" || state === "closed" || state === "rtl" ? "drawer" : "sidebar";
export const showSheetFooter = (state: MobileSessionsState) => state === "footer" || state === "no-updates" || state === "drawer";
