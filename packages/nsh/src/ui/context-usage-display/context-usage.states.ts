export const usageStates = [
  { id: "normal", reading: { state: "measured", percentage: 9.3, totalTokens: 9300 } },
  { id: "high", reading: { state: "measured", percentage: 105, colorPercentage: 94, totalTokens: 105000 }, showPercentIcon: true },
  { id: "unknown", reading: { state: "compacted" }, size: "compact", isMobile: true, showPercentIcon: true },
  { id: "pressed", reading: { state: "measured", percentage: 80, totalTokens: 80000 }, pressed: true, hideIcon: true },
] as const;
