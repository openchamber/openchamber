import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionRecapSpacerStates } from "../../src/ui/session-recap-spacer.states";
import reactDark from "../../units/session-recap-spacer/react.dark.layout.json";
import reactLight from "../../units/session-recap-spacer/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("SessionRecapNote", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-recap-spacer", { colorScheme: scheme });
      await app.waitFor("id:fixture");
      for (const { id, props } of sessionRecapSpacerStates) {
        const frame = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        expect(frame).toBeDefined();
        expect(app.count(`id:${id}-frame`)).toBe(1);
        expect(app.layout(`id:${id}-frame`)?.width).toBe(frame?.bounds.width);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!props.visibleRecap) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-recap-spacer");
    await app.waitFor("id:fixture");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("shows a named, plain-text recap only when one is available", async () => {
    const app = await openUnit("session-recap-spacer");
    await app.waitFor("id:fixture");
    expect(app.accessibility("id:session-recap-spacer-base")?.name).toBe("Récapitulatif de la session");
    expect(app.texts()).toContain("Récap : Mise à jour de chat.ts et tests passés.");
    expect(app.count("id:session-recap-spacer-empty")).toBe(0);
    expect(app.count("id:session-recap-spacer-missing")).toBe(0);
    expect(app.count("id:session-recap-spacer-busy")).toBe(0);
    expect(app.count("id:session-recap-spacer-quiet")).toBe(0);
    expect(app.count("id:session-recap-spacer-stale")).toBe(0);
  });

  test("caps a long recap at two lines on desktop and three on mobile", async () => {
    const app = await openUnit("session-recap-spacer");
    await app.waitFor("id:fixture");
    expect(app.layout("id:session-recap-spacer-narrow")?.height).toBe(36);
    expect(app.layout("id:session-recap-spacer-mobile")?.height).toBe(54);
  });

  test("turning the recap preference off removes the note and restoring it returns the exact text", async () => {
    const app = await openUnit("session-recap-spacer");
    const base = "id:session-recap-spacer-base";
    const toggle = "id:recap-enabled";
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Show recap", pressed: "true" });
    await app.press(toggle);
    expect(app.count(base)).toBe(0);
    expect(app.accessibility(toggle)?.pressed).toBe("false");
    await app.press(toggle);
    expect(app.count(base)).toBe(1);
    expect(app.texts()).toContain("Récap : Mise à jour de chat.ts et tests passés.");
  });
});
