import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import {
  toolResultPartsActionsStates,
  toolResultPartsFieldStates,
  toolResultPartsListRowStates,
  toolResultPartsListStates,
  toolResultPartsQuietActionStates,
  toolResultPartsSectionStates,
  toolResultPartsSessionLinkRowStates,
  toolResultPartsStates,
  toolResultPartsWebLinkRowStates,
} from "../../src/ui/tool-result-parts.states";
import reactDark from "../../units/tool-result-parts/react.dark.layout.json";
import reactLight from "../../units/tool-result-parts/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [
  ...toolResultPartsStates,
  ...toolResultPartsFieldStates,
  ...toolResultPartsQuietActionStates,
  ...toolResultPartsActionsStates,
  ...toolResultPartsWebLinkRowStates,
  ...toolResultPartsSessionLinkRowStates,
  ...toolResultPartsListRowStates,
  ...toolResultPartsListStates,
  ...toolResultPartsSectionStates,
];

describe("ToolResultParts", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("tool-result-parts", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("tool-result-parts");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a warning without text draws nothing", async () => {
    const app = await openUnit("tool-result-parts");
    expect(app.count("id:tool-result-parts-text-empty")).toBe(0);
    expect(app.count("id:tool-result-parts-base")).toBe(1);
  });

  test("a quiet action is a button named by its label, and a press calls onClick once", async () => {
    const app = await openUnit("tool-result-parts");
    const node = app.accessibility("id:tool-result-parts-quiet-action-base");
    expect(node?.role).toBe("button");
    expect(node?.name).toBe("Show the raw answer");
    expect(app.accessibility("id:tool-result-parts-quiet-action-no-icon")?.name).toBe("Retry");
    await app.press("id:tool-result-parts-quiet-action-base");
    expect(probeCount(app, "tool-result-parts-quiet-action-base:onClick")).toBe(1);
    expect(probeCount(app, "tool-result-parts-quiet-action-no-icon:onClick")).toBe(0);
  });

  test("actions show the open action beside the raw toggle, each pressed once", async () => {
    const app = await openUnit("tool-result-parts");
    await app.press("label:Open session");
    expect(probeCount(app, "tool-result-parts-actions-base:onOpen")).toBe(1);
    await app.press("id:tool-result-parts-actions-base-raw");
    expect(probeCount(app, "tool-result-parts-actions-base:onRawToggle")).toBe(1);
    expect(probeCount(app, "tool-result-parts-actions-base:onOpen")).toBe(1);
    expect(app.count("id:tool-result-parts-actions-open-only-raw")).toBe(0);
    expect(app.count("id:tool-result-parts-actions-raw-only-raw")).toBe(1);
  });

  test("a session row opens its session in its directory", async () => {
    const app = await openUnit("tool-result-parts");
    const node = app.accessibility("id:tool-result-parts-session-link-row-base");
    expect(node?.role).toBe("button");
    expect(node?.name).toBe("Port the tool result parts");
    expect(node?.disabled ?? false).toBe(false);
    await app.press("id:tool-result-parts-session-link-row-base");
    expect(probeCount(app, "tool-result-parts-session-link-row-base:openSession")).toBe(1);
  });

  test("a session row without a directory is disabled and a press does nothing", async () => {
    const app = await openUnit("tool-result-parts");
    expect(app.accessibility("id:tool-result-parts-session-link-row-disabled")?.disabled).toBe(true);
    await app.press("id:tool-result-parts-session-link-row-disabled").catch(() => undefined);
    expect(probeCount(app, "tool-result-parts-session-link-row-disabled:openSession")).toBe(0);
  });

  test("a session row without a title says it is untitled", async () => {
    const app = await openUnit("tool-result-parts");
    expect(app.accessibility("id:tool-result-parts-session-link-row-untitled")?.name).toBe("Untitled session");
    expect(app.texts()).toContain("Untitled session");
  });

  test("a list with no items says so, and a list with more items counts them", async () => {
    const app = await openUnit("tool-result-parts");
    const texts = app.texts();
    expect(texts).toContain("Nothing here");
    expect(texts).toContain("7 more");
    expect(app.count("id:tool-result-parts-list-empty-row-0")).toBe(0);
    expect(app.count("id:tool-result-parts-list-base-row-2")).toBe(1);
    expect(texts.filter((text) => text === "7 more").length).toBe(
      toolResultPartsListStates.filter(({ props }) => props.count > 0 && (props.more ?? 0) > 0).length,
    );
  });

  test("a section shows its label above its content", async () => {
    const app = await openUnit("tool-result-parts");
    const section = app.layout("id:tool-result-parts-section-base");
    const field = app.layout("id:tool-result-parts-section-base-field");
    expect(section).not.toBeNull();
    expect(field).not.toBeNull();
    if (!section || !field) return;
    expect(field.y).toBeGreaterThan(section.y);
    expect(app.texts()).toContain("Session");
  });
});
