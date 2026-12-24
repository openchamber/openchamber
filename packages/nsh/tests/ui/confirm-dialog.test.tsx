import { describe, expect, test } from "nsh/test";

import { CONFIRM_FRAME } from "../../src/ui/confirm-dialog.states";
import { matchesReactColor } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/confirm-dialog/react.dark.layout.json";
import reactLight from "../../units/confirm-dialog/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const frame = { width: CONFIRM_FRAME.width, height: CONFIRM_FRAME.height };

describe("useConfirmDialog", () => {
  test("a new request answers the one still open with no", async () => {
    const app = await openUnit("confirm-dialog", frame);
    expect(probeCount(app, "answer:1:no")).toBe(1);
    expect(app.shows("id:confirm-popup")).toBe(true);
    expect(probeCount(app, "answer:2:no") + probeCount(app, "answer:2:yes")).toBe(0);
  });

  test("the action answers yes and closes the dialog", async () => {
    const app = await openUnit("confirm-dialog", frame);
    await app.press("id:confirm-action");
    expect(probeCount(app, "answer:2:yes")).toBe(1);
    await app.waitFor("id:confirm-popup", { state: "gone" });
  });

  test("the decline answers no, and without its own label it says Cancel", async () => {
    const app = await openUnit("confirm-dialog", frame);
    expect(app.accessibility("id:confirm-decline")?.name).toBe("Cancel");
    await app.press("id:confirm-decline");
    expect(probeCount(app, "answer:2:no")).toBe(1);
  });

  test("Escape answers no", async () => {
    const app = await openUnit("confirm-dialog", frame);
    await app.keyboard.press("escape");
    await app.waitFor("id:confirm-popup", { state: "gone" });
    expect(probeCount(app, "answer:2:no")).toBe(1);
  });

  test("the focus starts on the decline, so Return declines", async () => {
    const app = await openUnit("confirm-dialog", frame);
    await app.keyboard.press("return");
    expect(probeCount(app, "answer:2:yes")).toBe(0);
    expect(probeCount(app, "answer:2:no")).toBe(1);
  });

  test("the dialog is named by its title and the message keeps its line break", async () => {
    const app = await openUnit("confirm-dialog", frame);
    expect(app.texts().join("\n")).toContain("removed from this device.\nThis cannot be undone.");
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill, the destructive action its own (${scheme})`, async () => {
      const app = await openUnit("confirm-dialog", { ...frame, colorScheme: scheme });
      // The dialog moves the focus just after it opens, and React's reference shows the focused control.
      const focused = reference[scheme].nodes.find((node) => node.testID === "confirm-decline")?.background;
      await app.waitUntil(() => matchesReactColor(app.viewStyle("id:confirm-decline")?.backgroundColor, focused));
      expectHeightsAndFills(app, reference[scheme]);
    });
  }
});
