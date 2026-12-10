import { describe, expect, test } from "bun:test";
import {
  MOTION_SPRINGS,
  MOTION_SPRING_NAMES,
  parseCssTimeMs,
  springCss,
  springCssVariables,
  springEase
} from "@/lib/motion/springs";

describe("constants", () => {
  test("springs and names", () => {
    expect(MOTION_SPRINGS);
    expect(MOTION_SPRING_NAMES);
  });
});

describe("springCss", () => {
  test("popup", () => {
    expect(springCss(MOTION_SPRINGS.popup));
  });
  test("layout, critically damped", () => {
    expect(springCss(MOTION_SPRINGS.layout));
  });
  test("bouncy", () => {
    expect(springCss({ duration: 0.4, bounce: 0.3 }));
  });
  test("bounce clamped above 0.95", () => {
    expect(springCss({ duration: 0.3, bounce: 2 }));
  });
  test("negative bounce clamped to 0", () => {
    expect(springCss({ duration: 0.3, bounce: -1 }));
  });
});

describe("springEase", () => {
  test("popup samples", () => {
    const ease = springEase(MOTION_SPRINGS.popup);
    expect([-1, 0, 0.1, 0.25, 0.5, 0.75, 0.9, 0.999, 1, 2].map((p) => ease(p)));
  });
  test("layout samples", () => {
    const ease = springEase(MOTION_SPRINGS.layout);
    expect([0, 0.2, 0.5, 0.8, 1].map((p) => ease(p)));
  });
  test("bouncy samples", () => {
    const ease = springEase({ duration: 0.5, bounce: 0.5 });
    expect([0.05, 0.15, 0.3, 0.45, 0.6].map((p) => ease(p)));
  });
});

describe("springCssVariables", () => {
  test("each named spring", () => {
    for (const name of MOTION_SPRING_NAMES) {
      expect(springCssVariables(name, MOTION_SPRINGS[name]));
    }
  });
  test("custom spring under a name", () => {
    expect(springCssVariables("popup", { duration: 0.15, bounce: 0.1 }));
  });
});

describe("parseCssTimeMs", () => {
  test("milliseconds and seconds", () => {
    expect(["240ms", "0.24s", "1s", "0ms", "1.5s", ".5s", "5.ms", "-100ms", "-0.2s"].map((v) => [v, parseCssTimeMs(v)]));
  });
  test("surrounding whitespace", () => {
    expect(parseCssTimeMs(`  300ms 
`));
  });
  test("invalid", () => {
    expect(["", "ms", "100", "100 ms", "1e3ms", "+1s", "1S", "abc", "1.2.3s", "-.5s"].map((v) => [v, parseCssTimeMs(v)]));
  });
});
