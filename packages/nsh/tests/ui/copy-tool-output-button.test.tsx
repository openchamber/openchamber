import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { copyToolOutputButtonStates } from "../../src/ui/copy-tool-output-button.states";
import reactDark from "../../units/copy-tool-output-button/react.dark.layout.json";
import reactLight from "../../units/copy-tool-output-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "copy-tool-output-button";
const [plain] = copyToolOutputButtonStates;

describe("CopyToolOutputButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every button has React's size and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of copyToolOutputButtonStates) {
        for (const testID of [id, `${id}-icon`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID)!;
          expect({ testID, tagged: expected !== undefined }).toEqual({ testID, tagged: true });
          const layout = app.layout(`id:${testID}`);
          expectReactBox({ testID, width: layout?.width, height: layout?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID,
            width: expected.bounds.width,
            height: expected.bounds.height,
            fill: expected.background,
          });
        }
      }
    });
  }

  test("a press copies the output once, says Copied output for 1.2 s, then Copy output again", async () => {
    const app = await openUnit(unit, { clock: {} });
    expect(app.accessibility(`id:${plain.id}`)).toMatchObject({ role: "button", name: "Copy output" });
    await app.press(`id:${plain.id}`);
    await app.waitUntil(() => app.accessibility(`id:${plain.id}`)?.name === "Copied output");
    // The output has a line break, so the record is counted in the whole log instead of by lines.
    expect((app.storage()[PROBE_KEY] ?? "").split(`copy:${plain.output}`).length - 1).toBe(1);
    await app.clock?.runFor(1100);
    expect(app.accessibility(`id:${plain.id}`)?.name).toBe("Copied output");
    await app.clock?.runFor(200);
    expect(app.accessibility(`id:${plain.id}`)?.name).toBe("Copy output");
  });

  test("the press does not reach the row around the button", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${plain.id}`);
    expect(probeCount(app, `${plain.id}:row`)).toBe(0);
  });

  test("a failed copy shows the failure toast and keeps the copy label", async () => {
    const app = await openUnit(unit);
    await app.press("id:copy-tool-output-button-failing");
    await app.waitUntil(() => app.texts().includes("Failed to copy output"));
    expect(app.accessibility("id:copy-tool-output-button-failing")?.name).toBe("Copy output");
  });

  test("a new output takes back the copied label at once", async () => {
    const app = await openUnit(unit, { clock: {} }, { interactive: "true" });
    await app.press(`id:${plain.id}`);
    await app.waitUntil(() => app.accessibility(`id:${plain.id}`)?.name === "Copied output");
    await app.press("id:change-output");
    expect(app.accessibility(`id:${plain.id}`)?.name).toBe("Copy output");
  });

  test("hover shows the label as a tooltip", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.hover(`id:${plain.id}`);
    await app.clock?.runFor(600);
    expect(app.texts()).toContain("Copy output");
  });
});
