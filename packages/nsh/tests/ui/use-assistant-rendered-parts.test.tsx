import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { assistantPartSamples } from "../../src/ui/use-assistant-rendered-parts.states";
import reactDark from "../../units/use-assistant-rendered-parts/react.dark.layout.json";
import reactLight from "../../units/use-assistant-rendered-parts/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("use-assistant-rendered-parts");

describe("useAssistantRenderedParts", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the full and sliced groups in ${scheme}`, async () => {
      const app = await openUnit("use-assistant-rendered-parts", { colorScheme: scheme });
      for (const { id } of assistantPartSamples) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React assistant parts fixture ${id}`);
        // The test host does not lay out a shown page, so its card is left out on both sides.
        const card = `${id}-page-shown`;
        const cardInReact = reference.nodes.find((node: { testID: string | null }) => node.testID === card)?.bounds.height ?? 0;
        const cardHeight = app.count(`id:${card}`) ? app.layout(`id:${card}`)?.height ?? Number.NaN : 0;
        expect({ id, card: cardHeight > 0 }).toEqual({ id, card: cardInReact > 0 });
        const height = app.layout(`id:${id}`)?.height;
        expectReactBox({ id: expected?.testID, height: height === undefined ? undefined : height - cardHeight, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height - cardInReact, fill: expected.background });
      }
    });
  }

  test("an end offset includes only the cut part and suppresses inline actions", async () => {
    const app = await open();
    expect(app.shows("id:assistant-slice-first-text")).toBe(true);
    expect(app.shows("id:assistant-slice-last-text")).toBe(true);
    expect(app.shows("id:assistant-slice-after-text")).toBe(false);
    expect(app.shows("id:assistant-slice-copy")).toBe(false);
    expect(app.texts()).toContain("first observation");
    expect(app.texts()).toContain("Second observation");
    expect(app.shows("id:assistant-edge-edit-tool")).toBe(false);
    expect(app.shows("id:assistant-missing-anchor-first-text")).toBe(false);
    expect(app.shows("id:assistant-all-copy")).toBe(true);
    await app.press("id:assistant-all-copy");
    expect(probeCount(app, "copy:assistant-all")).toBe(1);
  });

  test("renders pending thinking blocks, filters invisible completed ones, and follows the trace preference", async () => {
    const app = await open();
    expect(app.shows("id:assistant-all-thought-reasoning")).toBe(true);
    expect(app.shows("id:assistant-all-blank-thought-reasoning")).toBe(false);
    expect(app.shows("id:assistant-all-streaming-blank-reasoning")).toBe(false);
    expect(app.shows("id:assistant-stream-streaming-blank-reasoning")).toBe(true);
    await app.press("id:assistant-inline");
    expect(app.texts()).toContain("Check the edge of the file list");
    await app.press("id:assistant-reasoning");
    expect(app.shows("id:assistant-all-thought-reasoning")).toBe(false);
  });

  test("notices, reports, shown cards and static rows bypass the expandable tool row", async () => {
    const app = await open();
    for (const id of ["notice:timer-fixture-notice", "report:report-fixture-report", "read-static", "page-shown"]) {
      expect(app.shows(`id:assistant-all-${id}`)).toBe(true);
    }
    expect(app.shows("id:assistant-all-hidden-tool")).toBe(false);
    await app.press("id:assistant-all-edit-tool-header");
    expect(probeCount(app, "toggle:assistant-all:edit:true")).toBe(1);
  });

  test("the first unsliced answer opens selection; a clipped beginning does not duplicate its checkbox", async () => {
    const app = await open();
    await app.press("id:assistant-begin-selection");
    const checkbox = "id:assistant-all-first-select-checkbox";
    expect(app.accessibility(checkbox)?.name).toBe("Select answer");
    expect(app.accessibility(checkbox)?.checked).toBe("true");
    expect(app.shows("id:assistant-slice-first-select")).toBe(false);
    await app.press(checkbox);
    expect(app.accessibility(checkbox)?.checked).toBe("false");
    expect(probeCount(app, "selection:ses_assistant_fixture:answer:fixture-turn")).toBe(1);
  });
});
