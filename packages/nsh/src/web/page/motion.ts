import type { LayoutAnimationAnimation } from "nsh";

import type { PageElement, PageFrame } from "./dom";

export type Timing = { duration: number; delay: number; easing: string };

const SAMPLES = 48;
const SETTLED = Math.log(1000);
const CRITICAL_SETTLED = 9.233;
const NEARLY_CRITICAL = 1e-3;
const DEFAULT_MS = 300;

const sampled = (curve: (progress: number) => number): string => {
  const points = [0];
  for (let i = 1; i <= SAMPLES; i++) points.push(Math.round(curve(i / SAMPLES) * 1000) / 1000);
  return `linear(${points.join(",")})`;
};

function fittedSpring(damping: number): (progress: number) => number {
  const zeta = Math.min(1, Math.max(0.05, damping));
  if (zeta > 0.999) return (x) => x >= 1 ? 1 : 1 - (1 + CRITICAL_SETTLED * x) * Math.exp(-CRITICAL_SETTLED * x);
  const omega = SETTLED / zeta;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  return (x) => x >= 1 ? 1 : 1 - Math.exp(-zeta * omega * x) * (Math.cos(damped * x) + zeta * omega / damped * Math.sin(damped * x));
}

export function physicalSpring(stiffness: number, damping: number, mass = 1): Timing {
  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (!(omega > 0 && zeta > 0 && Number.isFinite(omega) && Number.isFinite(zeta))) return { duration: 0, delay: 0, easing: "linear" };
  let seconds: number;
  let left: (t: number) => number;
  if (Math.abs(zeta - 1) < NEARLY_CRITICAL) {
    seconds = CRITICAL_SETTLED / omega;
    left = (t) => (1 + omega * t) * Math.exp(-omega * t);
  } else if (zeta < 1) {
    const damped = omega * Math.sqrt(1 - zeta * zeta);
    seconds = SETTLED / (zeta * omega);
    left = (t) => Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + zeta * omega / damped * Math.sin(damped * t));
  } else {
    const root = Math.sqrt(zeta * zeta - 1);
    const weight = (zeta + root) / (2 * root);
    seconds = (SETTLED + Math.log(weight)) / (omega * (zeta - root));
    left = (t) => weight * Math.exp(-omega * (zeta - root) * t) + (1 - weight) * Math.exp(-omega * (zeta + root) * t);
  }
  return { duration: seconds * 1000, delay: 0, easing: sampled((x) => x >= 1 ? 1 : 1 - left(x * seconds)) };
}

const EASINGS = new Map([["linear", "linear"], ["easeIn", "ease-in"], ["easeOut", "ease-out"], ["easeInEaseOut", "ease-in-out"], ["keyboard", "ease-in-out"]]);

export function easing(transition: LayoutAnimationAnimation = {}): Timing {
  const { type = "easeInEaseOut", duration = DEFAULT_MS, delay = 0, springDamping, stiffness, damping, mass, bezier } = transition;
  if (type === "spring") {
    if (stiffness !== undefined || damping !== undefined || mass !== undefined) return { ...physicalSpring(stiffness ?? 170, damping ?? 26, mass), delay };
    return { duration, delay, easing: sampled(fittedSpring(springDamping ?? 0.7)) };
  }
  if (type === "bezier" && bezier) return { duration, delay, easing: `cubic-bezier(${bezier.join(",")})` };
  return { duration, delay, easing: EASINGS.get(type) ?? "ease-in-out" };
}

const SPRING = /^\s*spring\(([^)]*)\)\s*$/;

export function transitionSpring(timing: string): Timing | undefined {
  const spring = SPRING.exec(timing);
  if (!spring) return undefined;
  const [stiffness = 0, damping = 0, mass = 1] = spring[1]!.split(",").map(Number);
  return physicalSpring(stiffness, damping, mass);
}

type Place = { x: number; y: number };

const placeOf = (element: PageElement): Place => ({ x: element.offsetLeft, y: element.offsetTop });
const differs = (a: number, b: number) => Math.abs(a - b) >= 0.5;

function sizeFrames(element: PageElement, from: PageFrame, to: PageFrame): Record<string, string>[] {
  const frames: Record<string, string>[] = [{}, {}];
  const parent = element.parentNode;
  const flow = parent ? element.ownerDocument.defaultView.getComputedStyle(parent) : undefined;
  const flexes = flow?.display.endsWith("flex") === true;
  const row = flow?.flexDirection.startsWith("row") === true;
  for (const axis of ["width", "height"] as const) {
    if (!differs(from[axis], to[axis])) continue;
    const limit = axis === "width" ? "Width" : "Height";
    for (const [frame, size] of [[frames[0]!, from[axis]], [frames[1]!, to[axis]]] as const) {
      frame[axis] = `${size}px`;
      frame[`min${limit}`] = "0px";
      frame[`max${limit}`] = "none";
      if (flexes && row === (axis === "width")) frame.flex = "0 0 auto";
    }
  }
  return frames;
}
export function animateLayout(element: PageElement, transition?: LayoutAnimationAnimation): void {
  const facts = element.$page!;
  const window = element.ownerDocument.defaultView;
  const from = facts.frame;
  if (!from || !element.isConnected || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const unchanged = !differs(element.offsetWidth, from.width) && !differs(element.offsetHeight, from.height);
  const place = unchanged ? placeOf(element) : undefined;
  const move = (): boolean => {
    if (!element.isConnected) return true;
    const running = facts.gliding;
    running?.cancel();
    const box = window.getComputedStyle(element);
    const to = { width: parseFloat(box.width), height: parseFloat(box.height) };
    const resized = differs(from.width, to.width) || differs(from.height, to.height);
    const { easing: curve, ...timing } = easing(transition);
    const options = { ...timing, easing: curve, fill: "backwards" };
    if (resized) {
      const glide = element.animate(sizeFrames(element, from, to), options);
      glide.onfinish = () => { if (facts.gliding === glide) facts.gliding = undefined; };
      facts.gliding = glide;
    }
    if (!place) return resized;
    const now = placeOf(element);
    const moved = differs(place.x, now.x) || differs(place.y, now.y);
    if (moved) element.animate([{ translate: `${place.x - now.x}px ${place.y - now.y}px` }, { translate: "0px 0px" }], options);
    return resized || moved;
  };
  queueMicrotask(() => { if (!move()) requestAnimationFrame(() => { move(); }); });
}
