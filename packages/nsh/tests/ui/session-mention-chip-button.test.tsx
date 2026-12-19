import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionMentionChipButtonStates } from "../../src/ui/session-mention-chip-button.states";
import reactDark from "../../units/session-mention-chip-button/react.dark.layout.json";
import reactLight from "../../units/session-mention-chip-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-mention-chip-button";

describe("SessionMentionChipButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every chip has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of sessionMentionChipButtonStates) {
        for (const testID of [id, `${id}-icon`, `${id}-label`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect({ testID, tagged: expected !== undefined }).toEqual({ testID, tagged: true });
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID,
            height: expected!.bounds.height,
            fill: expected!.background,
          });
        }
      }
    });
  }

  test("shows React's labels", async () => {
    const app = await openUnit(unit);
    for (const node of reactLight.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });

  test("a press opens the session once, at its message when there is one, and does not reach the row", async () => {
    const app = await openUnit(unit);
    await app.press("id:session-mention-chip-session");
    expect(probeCount(app, "session-mention-chip-session:open:ses_relay:")).toBe(1);
    await app.press("id:session-mention-chip-message");
    expect(probeCount(app, "session-mention-chip-message:open:ses_release:msg_42")).toBe(1);
    expect(probeCount(app, "session-mention-chip-session:row")).toBe(0);
    expect(probeCount(app, "session-mention-chip-message:row")).toBe(0);
  });

  test("a chip is a button named by its label; the full title is its tooltip", async () => {
    const app = await openUnit(unit, { clock: {} });
    expect(app.accessibility("id:session-mention-chip-session")).toMatchObject({ role: "button", name: "Fix the relay cleanup" });
    await app.hover("id:session-mention-chip-message");
    await app.clock?.runFor(600);
    expect(app.texts().some((text) => text.startsWith("Release notes: Keep the old relay endpoint"))).toBe(true);
  });

  test("a long label stays inside its frame", async () => {
    const app = await openUnit(unit);
    expect(app.layout("id:session-mention-chip-narrow")!.width).toBeLessThanOrEqual(120);
    expect(app.layout("id:session-mention-chip-rtl-icon")!.x).toBeGreaterThan(app.layout("id:session-mention-chip-rtl-label")!.x);
  });
});
