import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { openUnit } from "../helpers/open-unit";
import reactDark from "../../units/number-input/react.dark.layout.json";
import reactLight from "../../units/number-input/react.light.layout.json";
import mobileDark from "../../units/number-input-mobile/react.dark.layout.json";
import mobileLight from "../../units/number-input-mobile/react.light.layout.json";

const reference = {
  "number-input": { light: reactLight, dark: reactDark },
  "number-input-mobile": { light: mobileLight, dark: mobileDark },
};

function commits(app: App, id: string): number[] {
  const recorded = app.storage()[PROBE_KEY] ?? "";
  const prefix = `commit:${id}:`;
  return recorded
    .split("\n")
    .filter((call) => call.startsWith(prefix))
    .map((call) => Number(call.slice(prefix.length)));
}

const decrease = (id: string) => `id:${id}-decrease`;
const increase = (id: string) => `id:${id}-increase`;

describe("NumberInput", () => {
  test("the step buttons are named Decrease value and Increase value", async () => {
    const app = await openUnit("number-input");
    expect(app.accessibility(decrease("number-value"))).toMatchObject({ role: "button", name: "Decrease value", disabled: false });
    expect(app.accessibility(increase("number-value"))).toMatchObject({ role: "button", name: "Increase value", disabled: false });
    expect(app.value("label:Retries")).toBe("100");
  });

  test("a step moves the value by the step and the field shows it", async () => {
    const app = await openUnit("number-input");
    await app.press(increase("number-value"));
    expect(app.value("label:Retries")).toBe("105");
    await app.press(decrease("number-value"));
    await app.press(decrease("number-value"));
    expect(app.value("label:Retries")).toBe("95");
    expect(commits(app, "number-value")).toEqual([105, 100, 95]);
  });

  test("a decimal step keeps the step's decimals", async () => {
    const app = await openUnit("number-input");
    await app.press(increase("number-decimal"));
    await app.press(increase("number-decimal"));
    expect(commits(app, "number-decimal")).toEqual([2, 2.5]);
    expect(app.value("label:Scale")).toBe("2.5");
  });

  test("the step button at a bound is disabled and the other is not", async () => {
    const app = await openUnit("number-input");
    expect(app.accessibility(decrease("number-at-min"))?.disabled).toBe(true);
    expect(app.accessibility(increase("number-at-min"))?.disabled).toBe(false);
    expect(app.accessibility(increase("number-at-max"))?.disabled).toBe(true);
    expect(app.accessibility(decrease("number-at-max"))?.disabled).toBe(false);
    await expect(app.press(decrease("number-at-min"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(commits(app, "number-at-min")).toEqual([]);
  });

  test("an empty field reads its fallback as the base: min, so decrease is disabled", async () => {
    const app = await openUnit("number-input");
    expect(app.value("label:Timeout")).toBe("");
    expect(app.accessibility(decrease("number-empty"))?.disabled).toBe(true);
    await app.press(increase("number-empty"));
    expect(commits(app, "number-empty")).toEqual([2]);
    expect(app.value("label:Timeout")).toBe("2");
  });

  test("typing commits each number, clamped to the bounds", async () => {
    const app = await openUnit("number-input");
    await app.clear("label:Retries");
    await app.type("label:Retries", "250");
    expect(commits(app, "number-value")).toEqual([2, 25, 200]);
  });

  test("emptying a clearable field clears the value; a field without onClear gets its value back on blur", async () => {
    const app = await openUnit("number-input");
    await app.press(increase("number-empty"));
    await app.clear("label:Timeout");
    expect(app.value("label:Timeout")).toBe("");
    expect(app.accessibility(decrease("number-empty"))?.disabled).toBe(true);
    await app.clear("label:Retries");
    expect(app.value("label:Retries")).toBe("");
    await app.press(increase("number-decimal"));
    expect(app.value("label:Retries")).toBe("100");
  });

  test("a disabled input takes no typing or steps", async () => {
    const app = await openUnit("number-input");
    expect(app.enabled("label:Port")).toBe(false);
    expect(app.accessibility(decrease("number-disabled"))?.disabled).toBe(true);
    expect(app.accessibility(increase("number-disabled"))?.disabled).toBe(true);
    expect(app.viewStyle(decrease("number-disabled"))?.opacity).toBe(0.5);
    expect(app.viewStyle("id:number-disabled")?.opacity).toBe(1);
  });

  test("the mobile form shows the value read-only, the empty label when there is none", async () => {
    const app = await openUnit("number-input-mobile");
    expect(app.texts()).toContain("100");
    expect(app.texts()).toContain("—");
    await app.press(increase("number-mobile-value"));
    expect(app.texts()).toContain("105");
    expect(commits(app, "number-mobile-value")).toEqual([105]);
    expect(app.accessibility(decrease("number-mobile-at-min"))?.disabled).toBe(true);
  });

  for (const unit of ["number-input", "number-input-mobile"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`every part has the React box and fill (${unit}, ${scheme})`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme });
        for (const node of reference[unit][scheme].nodes) {
          const layout = app.layout(`id:${node.testID}`);
          expectReactBox({ id: node.testID, height: layout?.height, width: layout?.width }, {
            id: node.testID,
            height: node.bounds.height,
            width: node.bounds.width,
          });
          const style = app.viewStyle(`id:${node.testID}`);
          expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null, opacity: style?.opacity }, {
            id: node.testID,
            fill: node.background,
            opacity: node.opacity,
          });
        }
      });
    }

  }
});

for (const scheme of ["light", "dark"] as const) {
  test(`a step button under the pointer takes the React hover fill and text (${scheme})`, async () => {
    const app = await openUnit("number-input", { colorScheme: scheme });
    const node = reference["number-input"][scheme].nodes.find((entry) => entry.testID === "number-value-increase");
    await app.hover("id:number-value-increase");
    expectReactBox({ id: "number-value-increase", hover: app.viewStyle("id:number-value-increase")?.backgroundColor ?? null }, {
      id: "number-value-increase", hover: node?.states.hover.background ?? null,
    });
  });
}

describe("NumberInput rapid steps and drafts", () => {
  test("rapid decrease then increase settles to the start value", async () => {
    const app = await openUnit("number-input-behavior");
    await app.press("id:held >> label:Decrease value");
    await app.press("id:held >> label:Increase value");
    expect(commits(app, "held")).toEqual([95, 100]);
  });

  test("rapid increase then decrease settles to the start value", async () => {
    const app = await openUnit("number-input-behavior");
    await app.press("id:held >> label:Increase value");
    await app.press("id:held >> label:Decrease value");
    expect(commits(app, "held")).toEqual([105, 100]);
  });

  test("six alternating clicks do not drift", async () => {
    const app = await openUnit("number-input-behavior");
    for (let round = 0; round < 3; round += 1) {
      await app.press("id:held >> label:Decrease value");
      await app.press("id:held >> label:Increase value");
    }
    expect(commits(app, "held")).toEqual([95, 100, 95, 100, 95, 100]);
  });

  test("clicks with the parent's value caught up between them", async () => {
    const app = await openUnit("number-input-behavior");
    await app.press("id:held >> label:Decrease value");
    await app.press("label:Rerender Held with the last commit");
    await app.press("id:held >> label:Increase value");
    await app.press("label:Rerender Held with the last commit");
    await app.press("id:held >> label:Increase value");
    expect(commits(app, "held")).toEqual([95, 100, 105]);
  });

  test("a typed value is the base of the next step", async () => {
    const app = await openUnit("number-input-behavior");
    await app.clear("label:Held");
    await app.type("label:Held", "110");
    await app.press("label:Rerender Held with the last commit");
    await app.press("id:held >> label:Increase value");
    // Pressing the parent's button takes the focus first, so the blur settles
    // the draft (110) before the parent catches up; React's test drives the
    // rerender before the blur. What it protects holds: the step reads 110.
    expect(commits(app, "held")).toEqual([1, 11, 110, 110, 115]);
  });

  test("a typed value below min is clamped and the step goes on from the clamp", async () => {
    const app = await openUnit("number-input-behavior");
    await app.clear("label:Floor");
    await app.type("label:Floor", "20");
    await app.press("label:Rerender Floor with the last commit");
    expect(app.value("label:Floor")).toBe("50");
    await app.press("id:floor >> label:Increase value");
    expect(commits(app, "floor").at(-1)).toBe(55);
    expect(app.accessibility("id:floor >> label:Decrease value")?.disabled).toBe(true);
  });

  test("a deferred field commits only when it is left, and keeps its draft over the parent's value", async () => {
    const app = await openUnit("number-input-behavior");
    await app.clear("label:Deferred");
    await app.type("label:Deferred", "100");
    expect(commits(app, "deferred")).toEqual([]);
    await app.press("label:Rerender Deferred with 40");
    expect(app.value("label:Deferred")).toBe("100");
    await app.keyboard.press("tab");
    expect(commits(app, "deferred")).toEqual([100]);
  });

  test("a deferred field commits once on Return", async () => {
    const app = await openUnit("number-input-behavior");
    await app.clear("label:Deferred");
    await app.type("label:Deferred", "100");
    await app.submit("label:Deferred");
    expect(commits(app, "deferred")).toEqual([100]);
  });
});
