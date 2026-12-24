import type { LayoutAnimationAnimation } from "nsh";

import { panelSpringDuration } from "@/lib/motion/panelSpring";

export const REDUCED_FADE_MS = 150;

const FADE_START_RADIANS = 3.372;
const FADE_END_RADIANS = 8.783;

type PanelFade = {
  transitionDelay: number;
  transitionDuration: number;
  transitionTimingFunction: `cubic-bezier(${string})`;
};

const frequency = (travel: number): number => (2 * Math.PI) / panelSpringDuration(travel);

export function panelSpringTiming(travel: number): `spring(${string})` {
  const omega = frequency(travel);
  return `spring(${omega * omega}, ${2 * omega})`;
}

export function panelSpringLayout(travel: number): LayoutAnimationAnimation {
  const omega = frequency(travel);
  return { type: "spring", stiffness: omega * omega, damping: 2 * omega, mass: 1 };
}

export const panelCloseMs = (travel: number): number => (1000 * FADE_END_RADIANS) / frequency(travel);

export function panelFade(travel: number, open: boolean): PanelFade {
  const ms = open ? 0 : 1000 / frequency(travel);
  return {
    transitionDelay: ms * FADE_START_RADIANS,
    transitionDuration: ms * (FADE_END_RADIANS - FADE_START_RADIANS),
    transitionTimingFunction: "cubic-bezier(0.1, 0.32, 0.16, 1)",
  };
}
