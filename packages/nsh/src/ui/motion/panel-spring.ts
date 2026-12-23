import type { LayoutAnimationAnimation } from "nsh";

import { panelSpringDuration } from "@/lib/motion/panelSpring";

const frequency = (travel: number): number => (2 * Math.PI) / panelSpringDuration(travel);

export function panelSpringTiming(travel: number): `spring(${string})` {
  const omega = frequency(travel);
  return `spring(${omega * omega}, ${2 * omega})`;
}

export function panelSpringLayout(travel: number): LayoutAnimationAnimation {
  const omega = frequency(travel);
  return { type: "spring", stiffness: omega * omega, damping: 2 * omega, mass: 1 };
}
