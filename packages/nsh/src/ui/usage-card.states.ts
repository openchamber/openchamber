import type { UsageWindow } from "@/types";

export type UsageCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  title: "5h" | "weekly";
  window: UsageWindow;
  subtitle?: string;
  showToggle?: boolean;
  toggleEnabled?: boolean;
};

const window = (overrides: Partial<UsageWindow>): UsageWindow => ({
  usedPercent: null,
  remainingPercent: null,
  windowSeconds: null,
  resetAfterSeconds: null,
  resetAt: null,
  resetAtFormatted: null,
  resetAfterFormatted: null,
  ...overrides,
});

export const usageCardStates: readonly UsageCardState[] = [
  { id: "usage-percent", width: 420, direction: "ltr", title: "5h", window: window({ usedPercent: 42, remainingPercent: 58, valueLabel: "42%", resetAtFormatted: "Fri 14:00" }) },
  { id: "usage-toggle", width: 420, direction: "ltr", title: "weekly", subtitle: "Claude Max", showToggle: true, toggleEnabled: true, window: window({ usedPercent: 91, remainingPercent: 9, valueLabel: "91%" }) },
  { id: "usage-balance", width: 420, direction: "ltr", title: "weekly", window: window({ valueLabel: "¥635.27", resetAtFormatted: "Mon 09:00" }) },
  { id: "usage-narrow", width: 220, direction: "ltr", title: "5h", subtitle: "A subscription with a long display name", window: window({ usedPercent: 7, remainingPercent: 93, valueLabel: "7%" }) },
  { id: "usage-rtl", width: 420, direction: "rtl", title: "5h", window: window({ usedPercent: 42, remainingPercent: 58, valueLabel: "42%", resetAtFormatted: "Fri 14:00" }) },
];
