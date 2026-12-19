import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { laneStatusIconStates } from "../../src/ui/lane-status-icon.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactions from "../../units/lane-status-icon/interactions.json";
import reactDark from "../../units/lane-status-icon/react.dark.layout.json";
import reactLight from "../../units/lane-status-icon/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const labels = {
  permission: "Waiting for your permission",
  question: "Waiting for your answer",
  working: "Working",
  failed: "Failed",
  stopped: "Stopped",
  notStarted: "Not started",
  noReply: "Finished without an answer",
  finished: "Finished",
};

describe("LaneStatusIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("lane-status-icon", { colorScheme: scheme });
      await app.waitFor("id:lane-status-icon-working-glyph");
      for (const { id } of laneStatusIconStates) {
        for (const part of [id, `${id}-frame`, `${id}-glyph`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`Missing React layout for ${part}`);
          const box = app.layout(`id:${part}`);
          expectReactBox({ id: part, height: box?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });

    test(`waiting uses the sidebar warning color and working uses the sidebar info color, ${scheme}`, async () => {
      const app = await openUnit("lane-status-icon", { colorScheme: scheme }, { colorProbe: "true" });
      await app.waitFor("id:lane-status-icon-working-glyph");
      const tint = (id: string) => app.viewStyle(`id:lane-status-icon-${id}-glyph`)?.backgroundColor;
      const tokens = theme.cssVars[scheme];
      expect(tint("permission")).toBe(tokens["status-warning"]);
      expect(tint("question")).toBe(tokens["status-warning"]);
      expect(tint("working")).toBe(tokens["status-info"]);
      expect(tint("failed")).toBe(tokens["status-error"]);
      expect(tint("no-reply")).toBe(tokens["status-warning"]);
      expect(tint("custom")).toBe(tokens["status-success"]);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("lane-status-icon");
    await app.waitFor("id:lane-status-icon-working-glyph");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the lane status and exposes the working spinner as an image", async () => {
    const app = await openUnit("lane-status-icon-en");
    await app.waitFor("id:lane-status-icon-working-glyph");
    for (const { id, props: { status } } of laneStatusIconStates) {
      if (status === "working") {
        expect(app.accessibility(`id:${id}-glyph`)?.role).toBe("image");
        expect(app.accessibility(`id:${id}-glyph`)?.name).toBe(labels[status]);
      } else {
        expect(app.accessibility(`id:${id}`)?.name).toBe(labels[status]);
      }
    }
    expect(app.count("role:button")).toBe(0);
  });

  test("the RTL icon sits at the frame's start and shows its translated title only on hover", async () => {
    const app = await openUnit("lane-status-icon", { clock: {} });
    const title = "انتهى دون إجابة";
    const [interaction] = interactions;
    if (!interaction) throw new Error("Missing title interaction");
    const target = interaction.steps[0].hover;
    await app.waitFor(`id:${target}`);
    const frame = app.layout(`id:${target}-frame`);
    const icon = app.layout(`id:${target}`);
    expect(icon && frame ? frame.x + frame.width - icon.x - icon.width : null).toBe(0);
    expect(app.accessibility(`id:${target}`)?.name).toBe(title);
    expect(app.texts()).not.toContain(title);
    for (const { hover } of interaction.steps) {
      await app.hover(`id:${hover}`);
      if (hover === target) await app.waitFor(`text:${title}`);
      else await app.waitFor(`text:${title}`, { state: "gone" });
    }
  });
});
