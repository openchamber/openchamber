import { expect, test } from "nsh/test";

import { panelCloseMs, panelFade, panelFlight, panelSpringLayout } from "../../src/ui/motion/panel-spring";

const FIRST_FRAME_MS = 1000 / 60;
const omegaOf = (seconds: number) => (2 * Math.PI) / seconds;
const wayLeft = (seconds: number, ms: number) => {
  const x = omegaOf(seconds) * (ms / 1000);
  return (1 + x) * Math.exp(-x);
};
const near = (value: number | undefined, wanted: number, within: number) =>
  value !== undefined && Math.abs(value - wanted) < within;
const travels = [
  { travel: 100, seconds: 0.13 },
  { travel: 280, seconds: 0.23 * Math.sqrt(280 / 480) },
  { travel: 480, seconds: 0.23 },
  { travel: 640, seconds: 0.23 },
  { travel: 0, seconds: 0.23 },
];

for (const { travel, seconds } of travels) {
  test(`a panel travelling ${travel} px moves on React's critically damped spring`, () => {
    const omega = omegaOf(seconds);
    const spring = panelSpringLayout(travel);
    expect(spring.type).toBe("spring");
    expect(spring.mass).toBe(1);
    expect(near(spring.stiffness, omega * omega, 1e-6)).toBe(true);
    expect(near(spring.damping, 2 * omega, 1e-6)).toBe(true);
    expect(spring.delay).toBeUndefined();
    const { delay, ...curve } = panelFlight(travel);
    expect(curve).toEqual(spring);
    expect(near(delay, -FIRST_FRAME_MS, 1e-6)).toBe(true);
  });

  test(`a panel closing over ${travel} px fades over the last 15% of its way`, () => {
    const fade = panelFade(travel, false);
    expect(near(wayLeft(seconds, fade.transitionDelay + FIRST_FRAME_MS), 0.15, 1e-4)).toBe(true);
    expect(near(wayLeft(seconds, fade.transitionDelay + fade.transitionDuration + FIRST_FRAME_MS), 0.0015, 1e-5)).toBe(true);
    expect(near(panelCloseMs(travel), fade.transitionDelay + fade.transitionDuration + FIRST_FRAME_MS, 1e-6)).toBe(true);
  });
}

test("an opening panel is opaque at once", () => {
  const fade = panelFade(280, true);
  expect(fade.transitionDelay).toBe(0);
  expect(fade.transitionDuration).toBe(0);
});
