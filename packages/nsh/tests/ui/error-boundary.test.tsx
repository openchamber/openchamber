import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { ERROR_COPY_KEY } from "../../harness/fixtures/error-boundary";
import { ERROR_MESSAGE } from "../../src/ui/error-boundary/error-boundary.states";
import closedDark from "../../units/error-boundary/react.dark.layout.json";
import closedLight from "../../units/error-boundary/react.light.layout.json";
import openDark from "../../units/error-boundary-details/react.dark.layout.json";
import openLight from "../../units/error-boundary-details/react.light.layout.json";

const reference = {
  "error-boundary": { light: closedLight, dark: closedDark },
  "error-boundary-details": { light: openLight, dark: openDark },
};

const SIZED = ["error-card", "error-header", "error-content", "error-description", "error-details", "error-summary", "error-trace", "error-actions", "error-retry", "error-copy"];

describe("ErrorBoundary", () => {
  test("a child that throws shows the fallback card instead", async () => {
    const app = await openUnit("error-boundary");
    expect(app.texts()).toContain("Something went wrong");
    expect(app.texts()).toContain("The application encountered an unexpected error. This has been logged for debugging.");
    expect(app.count("text:Recovered")).toBe(0);
  });

  test("Try again renders the children again once they no longer throw", async () => {
    const app = await openUnit("error-boundary");
    await app.press("label:Fix the error");
    await app.press("text:Try again");
    expect(app.texts()).toContain("Recovered");
    expect(app.count("text:Something went wrong")).toBe(0);
  });

  test("Try again while the child still throws shows the card again", async () => {
    const app = await openUnit("error-boundary");
    await app.press("text:Try again");
    expect(app.texts()).toContain("Something went wrong");
  });

  test("Copy hands over the error with its stack and says Copied for 1.5 s", async () => {
    const app = await openUnit("error-boundary", { clock: {} });
    await app.press("id:error-copy");
    expect(probeCount(app, "copy")).toBe(1);
    const payload = app.storage()[ERROR_COPY_KEY] ?? "";
    expect(payload.startsWith(`Error: ${ERROR_MESSAGE}\n\nStack:\n`)).toBe(true);
    expect(app.texts()).toContain("Copied");
    const clock = app.clock;
    if (!clock) throw new Error("the test opened the app without a manual clock");
    await clock.runFor(1400);
    expect(app.texts()).toContain("Copied");
    await clock.runFor(200);
    expect(app.texts()).not.toContain("Copied");
    expect(app.texts()).toContain("Copy");
  });

  test("Error details opens and closes the error text", async () => {
    const app = await openUnit("error-boundary");
    expect(app.accessibility("label:Error details")?.expanded).toBe(false);
    expect(app.count("id:error-trace")).toBe(0);
    await app.press("label:Error details");
    expect(app.accessibility("label:Error details")?.expanded).toBe(true);
    expect(app.texts()).toContain(`Error: ${ERROR_MESSAGE}`);
    await app.press("label:Error details");
    expect(app.count("id:error-trace")).toBe(0);
  });

  test("the summary takes the React hover fill", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const app = await openUnit("error-boundary", { colorScheme: scheme });
      await app.hover("id:error-summary");
      const node = reference["error-boundary"][scheme].nodes.find((entry) => entry.testID === "error-summary");
      expectReactBox({ id: "error-summary", hover: app.viewStyle("id:error-summary")?.backgroundColor ?? null }, {
        id: "error-summary", hover: node?.states.hover.background,
      });
    }
  });

  for (const unit of ["error-boundary", "error-boundary-details"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${unit}: every part has the React size and fill (${scheme})`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme, width: 640, height: 800 });
        for (const node of reference[unit][scheme].nodes) {
          const layout = app.layout(`id:${node.testID}`);
          const sized = SIZED.includes(node.testID);
          expectReactBox({ id: node.testID, height: layout?.height, width: sized ? layout?.width : null }, {
            id: node.testID,
            height: node.bounds.height,
            width: sized ? node.bounds.width : null,
          });
          const style = app.viewStyle(`id:${node.testID}`);
          expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
        }
      });
    }
  }
});
