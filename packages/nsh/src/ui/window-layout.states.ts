export const windowLayoutStates = [
  { id: "main", context: false, width: 1080, rtl: false },
  { id: "context", context: true, width: 1080, rtl: false },
  { id: "main-narrow-rtl", context: false, width: 420, rtl: true },
  { id: "context-narrow-rtl", context: true, width: 420, rtl: true },
] as const;
