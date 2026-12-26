import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { recipientRowStates } from "../../src/ui/recipient-row.states";
import reactDark from "../../units/recipient-row/react.dark.layout.json";
import reactLight from "../../units/recipient-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...recipientRowStates];
const PARTS = ["label", "status", "actions", "summary", "error", "copy-link", "copy-pin"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];

describe("RecipientRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("recipient-row", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("recipient-row");
    // The states count from the moment the app starts, so a clock time never repeats React's.
    const clock = /\d{2}:\d{2} [AP]M/;
    expectReactTexts(app, reactLight.nodes.filter((node: { text: string | null }) => !clock.test(node.text ?? "")));
    const timed = (texts: readonly string[], start: string) => texts.filter((text) => clock.test(text) && text.startsWith(start)).length;
    const react = reactLight.nodes.flatMap(({ text }: { text: string | null }) => text ? [text] : []);
    for (const start of ["Opened ", "Answered "]) expect({ start, timed: timed(app.texts(), start) }).toEqual({ start, timed: timed(react, start) });
  });

  test("an unopened link waits and offers its link and PIN", async () => {
    const app = await openUnit("recipient-row");
    expect(app.accessibility("id:recipient-row-base-copy-link")?.name).toBe("Copy link");
    expect(app.count("id:recipient-row-account-copy-link")).toBe(0);
  });

  test("the actions are offered only where they apply", async () => {
    const app = await openUnit("recipient-row");
    expect(app.accessibility("id:recipient-row-base-actions")?.name).toBe("Actions for Olena");
    expect(app.count("id:recipient-row-draft-actions")).toBe(0);
    expect(app.count("id:recipient-row-cancelled-actions")).toBe(0);
    expect(app.count("id:recipient-row-answered-actions")).toBe(0);
    await app.press("id:recipient-row-not-ready-actions");
    await app.waitFor("id:recipient-row-not-ready-cancel");
    expect(app.count("id:recipient-row-not-ready-resend")).toBe(0);
  });

  test("an expired page can be dismissed once", async () => {
    const app = await openUnit("recipient-row");
    await app.press("id:recipient-row-expired-actions");
    await app.press("id:recipient-row-expired-dismiss");
    await app.waitUntil(() => probeCount(app, "recipient-row-expired:dismiss") === 1);
    await app.waitUntil(() => probeCount(app, "recipient-row-expired:reload") === 1);
  });

  test("making a new link for an open page asks first", async () => {
    const app = await openUnit("recipient-row");
    await app.press("id:recipient-row-base-actions");
    await app.press("id:recipient-row-base-resend");
    await app.waitFor("id:recipient-row-base-confirm-decline");
    await app.press("id:recipient-row-base-confirm-decline");
    expect(probeCount(app, "recipient-row-base:resend")).toBe(0);
    await app.press("id:recipient-row-base-actions");
    await app.press("id:recipient-row-base-resend");
    await app.press("id:recipient-row-base-confirm-action");
    await app.waitUntil(() => probeCount(app, "recipient-row-base:resend") === 1);
  });

  test("an expired page is sent again without asking", async () => {
    const app = await openUnit("recipient-row");
    await app.press("id:recipient-row-expired-actions");
    await app.press("id:recipient-row-expired-resend");
    await app.waitUntil(() => probeCount(app, "recipient-row-expired:resend") === 1);
    expect(app.count("id:recipient-row-expired-confirm-popup")).toBe(0);
  });

  test("cancelling asks first and then cancels once", async () => {
    const app = await openUnit("recipient-row");
    await app.press("id:recipient-row-locked-actions");
    await app.press("id:recipient-row-locked-cancel");
    await app.press("id:recipient-row-locked-confirm-action");
    await app.waitUntil(() => probeCount(app, "recipient-row-locked:cancel") === 1);
  });
});
