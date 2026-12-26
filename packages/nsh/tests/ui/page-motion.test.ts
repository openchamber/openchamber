import { expect, test } from "bun:test";

import { easing, physicalSpring, transitionSpring } from "../../src/web/page/motion";

const pointsOf = (curve: string) => curve.slice("linear(".length, -1).split(",").map(Number);

test("a fitted spring keeps its duration and ends at its place", () => {
  const { duration, easing: curve } = easing({ type: "spring", duration: 294, springDamping: 1 });
  const points = pointsOf(curve);
  expect(duration).toBe(294);
  expect(points).toHaveLength(49);
  expect([points[0], points.at(-1)]).toEqual([0, 1]);
  expect(points[12]).toBeCloseTo(1 - (1 + 9.233 / 4) * Math.exp(-9.233 / 4), 3);
  expect(points.every((value, i) => i === 0 || value >= points[i - 1]!)).toBe(true);
});

test("a loose spring overshoots", () => {
  expect(Math.max(...pointsOf(easing({ type: "spring", duration: 300, springDamping: 0.5 }).easing))).toBeGreaterThan(1.1);
});

test("a physical spring times itself, whatever its damping", () => {
  const omega = 20;
  expect(physicalSpring(omega * omega, 2 * omega).duration).toBeCloseTo(9233 / omega, 3);
  for (const damping of [10, 40, 90]) {
    const { duration, easing: curve } = physicalSpring(400, damping);
    expect(duration).toBeGreaterThan(0);
    expect(pointsOf(curve).at(-2)).toBeCloseTo(1, 1);
  }
  expect(physicalSpring(0, 10).duration).toBe(0);
});

test("a transition reads spring() and leaves CSS timings alone", () => {
  expect(transitionSpring("spring(400, 40)")).toEqual(physicalSpring(400, 40));
  expect(transitionSpring("cubic-bezier(0.1, 0.32, 0.16, 1)")).toBeUndefined();
  expect(easing({ type: "bezier", bezier: [0.22, 1, 0.36, 1], duration: 280 })).toEqual({ duration: 280, delay: 0, easing: "cubic-bezier(0.22,1,0.36,1)" });
});
