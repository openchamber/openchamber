import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { chatExternalLinkStates } from "../../src/ui/chat-external-link.states";
import reactDark from "../../units/chat-external-link/react.dark.layout.json";
import reactLight from "../../units/chat-external-link/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "chat-external-link";

describe("ChatExternalLink", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of chatExternalLinkStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, tagged: expected !== undefined }).toEqual({ id, tagged: true });
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id,
          height: expected!.bounds.height,
          fill: expected!.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a plain press hands the link to the chat's opener once, with the link as written", async () => {
    const app = await openUnit(unit);
    await app.press("id:chat-external-link");
    expect(probeCount(app, "chat-external-link:open:https://example.com/docs")).toBe(1);
    await app.press("id:chat-external-link-row");
    expect(probeCount(app, "chat-external-link-row:open:https://example.com/search?q=nsh")).toBe(1);
  });

  test("a modified press leaves the chat's opener alone", async () => {
    const app = await openUnit(unit);
    await app.keyboard.down("mod");
    await app.press("id:chat-external-link");
    await app.keyboard.up("mod");
    expect(probeCount(app, "chat-external-link:open:https://example.com/docs")).toBe(0);
    expect(app.openedUrls()).toEqual(["https://example.com/docs"]);
  });

  test("a safe link is a link named by its text or its aria label; a javascript: link is no link", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:chat-external-link")).toMatchObject({ role: "link", name: "https://example.com/docs" });
    expect(app.accessibility("id:chat-external-link-named")).toMatchObject({ role: "link", name: "Open the release notes" });
    expect(app.accessibility("id:chat-external-link-unsafe")?.role ?? null).not.toBe("link");
  });

  test("the title shows as a tooltip on hover", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.hover("id:chat-external-link");
    await app.clock?.runFor(600);
    expect(app.texts().filter((text) => text === "https://example.com/docs").length).toBe(2);
  });

  test("a long link stays on one line inside its frame", async () => {
    const app = await openUnit(unit);
    const link = app.layout("id:chat-external-link-long")!;
    expect(link.width).toBeLessThanOrEqual(160);
    expect(link.height).toBe(app.layout("id:chat-external-link")!.height);
  });
});
