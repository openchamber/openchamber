import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { uiBlockStates } from "../../src/ui/ui-block.states";
import reactDark from "../../units/ui-block/react.dark.layout.json";
import reactLight from "../../units/ui-block/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const probes = (app: App, prefix: string) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));

describe("UiBlock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("ui-block", { colorScheme: scheme });
      for (const { id } of uiBlockStates) {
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
    const app = await openUnit("ui-block");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a block that cannot be drawn says why, reports it once and folds its source", async () => {
    const app = await openUnit("ui-block");
    expect(app.texts()).toContain("This block could not be drawn.");
    expect(probes(app, "not-drawn:ui-block-invalid")).toHaveLength(1);
    expect(app.texts()).not.toContain("root = Stack([missing");
    await app.press("id:ui-block-invalid-source");
    expect(app.texts()).toContain("root = Stack([missing");
    expect(app.accessibility("id:ui-block-invalid-source")?.role).toBe("button");
  });

  test("a waiting form without buttons gets one that sends its fields", async () => {
    const app = await openUnit("ui-block");
    expect(app.count("id:ui-block-form-button-Send")).toBe(1);
    await app.type("id:ui-block-form", "Atlas");
    await app.press("id:ui-block-form-button-Send");
    const sent = probes(app, "page:ui-block-form:");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Atlas");
  });

  test("a reply's single decision goes out when its button is pressed, and the block says Sent", async () => {
    const app = await openUnit("ui-block");
    await app.press("id:ui-block-reply-button-Fix now");
    expect(probes(app, "reply:ui-block-reply:")).toHaveLength(1);
    expect(app.texts()).toContain("Sent");
    expect(app.texts()).toContain("Fix now");
    expect(app.count("id:ui-block-reply-button-Later")).toBe(0);
  });

  test("a block without a host gets no Send and no source fold", async () => {
    const app = await openUnit("ui-block");
    expect(app.count("id:ui-block-card-button-Send")).toBe(0);
    expect(app.count("id:ui-block-card-source")).toBe(0);
  });

  test("progress is a progressbar named by its label", async () => {
    const app = await openUnit("ui-block");
    expect(app.texts()).toContain("64%");
    expect(app.accessibility("label:Migration")?.role).toBe("progressbar");
  });

  test("a static steps flow reads every title", async () => {
    const app = await openUnit("ui-block");
    for (const title of ["Plan", "Port", "Verify"]) expect(app.texts()).toContain(title);
  });

  test("a narrow card wraps its title instead of widening the frame", async () => {
    const app = await openUnit("ui-block");
    expect(app.layout("id:ui-block-narrow")?.width ?? 0).toBeLessThanOrEqual(240);
  });
});
