import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { connectionNoticeEditor, connectionNoticeHostStates } from "../../src/ui/connection-notice-host.states";
import interactions from "../../units/connection-notice-host/interactions.json";
import reactDark from "../../units/connection-notice-host/react.dark.layout.json";
import reactLight from "../../units/connection-notice-host/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("ConnectionNoticeHost", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("connection-notice-host", { colorScheme: scheme });
      for (const { id, message } of connectionNoticeHostStates) {
        const frame = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        expect(frame).toBeDefined();
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!message) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}-frame`)).toBe(1);
        expect(app.count(`id:${id}`)).toBe(1);
        expect(app.layout(`id:${id}`)?.width).toBe(expected?.bounds.width);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("connection-notice-host");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const [index, interaction] of interactions.entries()) {
    test(interaction.id, async () => {
      const app = await openUnit("connection-notice-host");
      const editor = `id:${connectionNoticeEditor}-editor`;
      const host = `id:${connectionNoticeEditor}`;
      expect(app.layout(`id:${connectionNoticeEditor}-frame`)?.height).toBe(app.layout(editor)?.height);
      expect(app.accessibility(editor)).toMatchObject({ name: "Plan, build, or ask", role: "textbox", disabled: false });
      expect(app.count(host)).toBe(0);
      for (const step of interaction.steps) {
        if (step.type !== undefined) await app.type(`id:${step.type}`, step.text);
        if (step.waitFor !== undefined) await app.waitFor(`${host} >> id:${step.waitFor}`);
        if (step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
      }
      expect(app.value(editor)).toBe("draft".slice(0, 5 - index));
      expect(app.count(host)).toBe(index === 2 ? 0 : 1);
      if (index === 2) expect(app.layout(`id:${connectionNoticeEditor}-frame`)?.height).toBe(app.layout(editor)?.height);
    });
  }
});
