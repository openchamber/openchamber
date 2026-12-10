export const LOGO_TIERS = 3;
export const TIER_OPACITY = [0.22, 0.27, 0.85] as const;
export const TIER_REST = [0.12, 0.15, 0.38] as const;
export const TIER_LIT = [0.55, 0.48, 0.85] as const;

export function tierOpacity(index: number, animated: boolean, lit: number): number {
  if (!animated) return TIER_OPACITY[index];
  return index === lit ? TIER_LIT[index] : TIER_REST[index];
}

export type LogoState = { id: string; size: number; animated?: boolean; variant?: "default" | "splash" };

export const logoStates: LogoState[] = [
  { id: "logo-default", size: 70 },
  { id: "logo-small", size: 24 },
  { id: "logo-large", size: 120 },
  { id: "logo-splash", size: 70, variant: "splash" },
];
