import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { chatQuoteMarkPopoverStates } from "../../src/ui/chat-quote-mark-popover.states";
import reactDark from "../../units/chat-quote-mark-popover/react.dark.layout.json";
import reactLight from "../../units/chat-quote-mark-popover/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("ChatQuoteMarkPopover", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every popover has React's height, ${scheme}`, async () => {
      const app = await openUnit("chat-quote-mark-popover", { colorScheme: scheme });
      for (const { id } of chatQuoteMarkPopoverStates) {
        const part = app.count(`id:${id}-editor`) ? `${id}-editor` : `${id}-viewer`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${part}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("a comment shows with edit and remove", async () => {
    const app = await openUnit("chat-quote-mark-popover");
    const id = "chat-quote-mark-popover-comment";
    expect(app.texts().join("\n")).toContain("Check this against the release notes");
    expect(app.accessibility(`id:${id}-edit`)?.label).toBe("Edit comment");
    await app.press(`id:${id}-remove`);
    expect(probeCount(app, `${id}:remove`)).toBe(1);
  });

  test("edit opens the field with the comment and save keeps the trimmed text", async () => {
    const app = await openUnit("chat-quote-mark-popover");
    const id = "chat-quote-mark-popover-comment";
    await app.press(`id:${id}-edit`);
    await app.waitFor(`id:${id}-input`);
    expect(app.value(`id:${id}-input`)).toBe("Check this against the release notes");
    await app.type(`id:${id}-input`, " too  ");
    await app.press(`id:${id}-save`);
    expect(probeCount(app, `${id}:save:Check this against the release notes too`)).toBe(1);
    expect(probeCount(app, `${id}:editing:false`)).toBe(1);
  });
});
