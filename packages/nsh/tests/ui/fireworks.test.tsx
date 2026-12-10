import { describe, expect, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import confetti from "../../units/fireworks-confetti/react.samples.json";
import ghost from "../../units/fireworks-ghost/react.samples.json";
import holiday from "../../units/fireworks-holiday/react.samples.json";
import salute from "../../units/fireworks-salute/react.samples.json";
import { fireworksShowDurationMs, fireworksShowFor } from "../../src/ui/fireworks/fireworks-shows";
import { FIREWORKS_TEST_ID, fireworksStates } from "../../src/ui/fireworks/fireworks.states";
import { particlesOf } from "../../src/ui/fireworks/particles";
import { ORNAMENT_DRAWINGS } from "../../src/ui/fireworks/ornaments.generated";
import { candyPaths, GHOST_PATHS } from "../../src/ui/fireworks/halloween-drawings";
import { Path2D } from "nsh";

type Sample = { ms: number; particles: { matrix: number[]; opacity: number; sway: number; box: { left: number; top: number; width: number; height: number }; origin: string }[] };

const reference = {
  "fireworks-confetti": confetti,
  "fireworks-salute": salute,
  "fireworks-ghost": ghost,
  "fireworks-holiday": holiday,
} satisfies Record<(typeof fireworksStates)[number]["unit"], { samples: Sample[] }>;

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

describe("Fireworks", () => {
  for (const state of fireworksStates) {
    test(`${state.unit}: every particle has, at every sampled moment, the box, transform and opacity the React keyframes give`, () => {
      const particles = particlesOf(fireworksShowFor({ kind: state.kind }, state.celebration));
      const samples = reference[state.unit].samples;
      expect(particles.length).toBe(samples[0].particles.length);
      const misses: unknown[] = [];
      for (const sample of samples) {
        particles.forEach((particle, index) => {
          const expected = sample.particles[index];
          const frame = particle.frame(sample.ms);
          const matrixOk = frame.matrix.every((value, at) => near(value, expected.matrix[at], at < 4 ? 0.002 : 0.05));
          const opacityOk = near(frame.opacity, expected.opacity, 0.002);
          const swayOk = near(frame.sway, expected.sway, 0.05);
          const box = particle.box;
          const boxOk =
            box.left === expected.box.left && box.top === Math.round(expected.box.top * 100) / 100 && box.width === expected.box.width && box.height === expected.box.height;
          const originOk = expected.origin === `${particle.origin.x}px ${particle.origin.y}px`;
          if (!(matrixOk && opacityOk && swayOk && originOk && (boxOk || particle.paint.kind === "streak")))
            misses.push({ ms: sample.ms, index, ours: { ...frame, box, origin: particle.origin }, react: expected });
        });
      }
      expect(misses.slice(0, 3)).toEqual([]);
    });
  }

  test("every ornament, the ghost and the candy are paths NSH parses", () => {
    const paths = [...Object.values(ORNAMENT_DRAWINGS).flat(2), ...GHOST_PATHS, ...candyPaths("#000")];
    expect(Object.keys(ORNAMENT_DRAWINGS).length).toBe(26);
    for (const path of paths) expect(() => new Path2D(path.d)).not.toThrow();
  });

  test("a celebration shows its canvas over the screen for the show's time, then goes", async () => {
    const app = await openUnit("fireworks-trigger", { clock: {} });
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(0);
    app.clock?.pause();
    await app.press("text:Celebrate");
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(1);
    const layout = app.layout(`id:${FIREWORKS_TEST_ID}`);
    expect({ width: layout?.width, height: layout?.height }).toEqual({ width: 1280, height: 800 });
    const duration = fireworksShowDurationMs(fireworksShowFor({ kind: "merge" }, null));
    await app.clock?.runFor(duration - 100);
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(1);
    await app.clock?.runFor(200);
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(0);
  });

  test("dismissing ends it at once, and a new celebration starts over", async () => {
    const app = await openUnit("fireworks-trigger", { clock: {} });
    app.clock?.pause();
    await app.press("text:Celebrate");
    await app.press("text:Dismiss");
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(0);
    await app.press("text:Celebrate");
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(1);
  });

  test("triggering during a show replaces its dismissal timer", async () => {
    const app = await openUnit("fireworks-trigger", { clock: {} });
    app.clock?.pause();
    const duration = fireworksShowDurationMs(fireworksShowFor({ kind: "merge" }, null));
    await app.press("text:Celebrate");
    await app.clock?.runFor(500);
    await app.press("text:Celebrate");
    await app.clock?.runFor(duration - 250);
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(1);
    await app.clock?.runFor(500);
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(0);
  });

  test("with reduced motion nothing is drawn", async () => {
    const app = await openUnit("fireworks-trigger", { clock: {}, reducedMotion: true });
    await app.press("text:Celebrate");
    expect(app.count(`id:${FIREWORKS_TEST_ID}`)).toBe(0);
  });
});
