import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/message-body/react.dark.layout.json";
import reactLight from "../../units/message-body/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "message-body";
const open = (branch: string) => openUnit(unit, {}, { state: `${unit}-${branch}` });

describe("MessageBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the user bubble matches React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const id = `${unit}-user`;
      const layout = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!layout) throw new Error(`Missing React layout for ${id}`);
      expect(app.count(`id:${id}`)).toBe(1);
      expectReactBox({ id: layout?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: layout?.testID, height: layout.bounds.height, fill: layout.background });
      expect(app.texts()).toContain("Show the current project.");
    });
  }

  test("the user actions forward a copy activation without drawing the bubble again", async () => {
    const app = await open("touch-actions");
    const copy = "label:Copy message text";
    expect(app.texts()).not.toContain("Show the current project.");
    expect(app.accessibility(copy)).toMatchObject({ role: "button", disabled: false });
    await app.press(copy);
    await app.waitUntil(() => probeCount(app, `${unit}-touch-actions:copy`) === 1);
  });

  test("pending actions keep Copy and leave history actions to the delivered message", async () => {
    const pending = await open("pending-actions");
    expect(pending.count("label:Copy message text")).toBe(1);
    expect(pending.count("label:Revert to this message")).toBe(0);
    const delivered = await open("actions");
    expect(delivered.count("label:Revert to this message")).toBe(1);
  });

  test("the assistant branch forwards the model name with a provider icon and with its fallback", async () => {
    for (const branch of ["provider-icon", "provider-fallback"]) {
      const app = await open(branch);
      expect(app.texts()).toContain("Test model");
      expect(app.count("label:Copy message text")).toBe(0);
    }
  });

  test("a long user prompt expands and collapses", async () => {
    const app = await open("long-user");
    await app.press("text:Show more");
    expect(app.texts()).toContain("Show less");
    await app.press("text:Show less");
    expect(app.texts()).toContain("Show more");
  });

  test("the collapsed user quote count includes every hidden quote", async () => {
    const app = await open("quotes");
    await app.press("text:+2 more · Show more");
    expect(app.texts().filter((text) => text.includes("Quoted from an earlier message"))).toHaveLength(3);
    const commented = await open("commented-quote");
    await commented.press("text:+1 more · Show more");
    expect(commented.texts()).toContain("Why this one?");
  });
});
