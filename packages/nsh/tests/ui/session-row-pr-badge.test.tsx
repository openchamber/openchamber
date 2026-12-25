import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sessionRowPrBadgeStates } from "../../src/ui/session-row-pr-badge.states";
import reactDark from "../../units/session-row-pr-badge/react.dark.layout.json";
import reactLight from "../../units/session-row-pr-badge/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("SessionRowPrBadge", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-row-pr-badge", { colorScheme: scheme });
      let compared = 0;
      for (const id of sessionRowPrBadgeStates.flatMap((state) => [state.id, `${state.id}-more`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(sessionRowPrBadgeStates.length - 1);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-row-pr-badge");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the badge is a button named by every ref and opens the first one once", async () => {
    const app = await openUnit("session-row-pr-badge");
    expect(app.accessibility("id:session-row-pr-badge-more")?.role).toBe("button");
    expect(app.accessibility("id:session-row-pr-badge-more")?.name).toBe("PR #412, PR #415, PR #420");
    await app.press("id:session-row-pr-badge-open");
    expect(probeCount(app, "open:session-row-pr-badge-open:https://github.com/acme/app/pull/412")).toBe(1);
  });

  test("a ref without a link is disabled", async () => {
    const app = await openUnit("session-row-pr-badge");
    expect(app.accessibility("id:session-row-pr-badge-no-url")?.disabled).toBe(true);
    await expect(app.press("id:session-row-pr-badge-no-url")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("the extra count opens nothing", async () => {
    const app = await openUnit("session-row-pr-badge");
    await app.press("id:session-row-pr-badge-more-more");
    expect(probeCount(app, "open:session-row-pr-badge-more:https://github.com/acme/app/pull/412")).toBe(0);
  });

  test("a one-line timeline row shows the mark alone", async () => {
    const app = await openUnit("session-row-pr-badge");
    expect(app.count("id:session-row-pr-badge-one-line-more")).toBe(0);
  });

  test("the keyboard reaches the badge and Enter opens the first ref once", async () => {
    const app = await openUnit("session-row-pr-badge");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "open:session-row-pr-badge-open:https://github.com/acme/app/pull/412")).toBe(1);
  });

  test("a ref without a state colour still opens, and its count follows the label", async () => {
    const app = await openUnit("session-row-pr-badge");
    expect(app.texts()).toContain("acme/app#77");
    expect(app.texts()).toContain("+1");
    await app.press("id:session-row-pr-badge-uncoloured");
    expect(probeCount(app, "open:session-row-pr-badge-uncoloured:https://github.com/acme/app/pull/77")).toBe(1);
  });

  test("hovering lists every ref", async () => {
    const app = await openUnit("session-row-pr-badge");
    await app.hover("id:session-row-pr-badge-more");
    await app.waitUntil(() => app.shows("id:session-row-pr-badge-more-tooltip"), { timeout: 2000 });
    for (const text of ["Make the sidebar rows faster (#412)", "Make the sidebar rows faster (#415)", "Make the sidebar rows faster (#420)"]) expect(app.texts()).toContain(text);
  });

  test("the list stays while the pointer is on it and closes 750 ms after the pointer leaves", async () => {
    const app = await openUnit("session-row-pr-badge", { clock: {} });
    const list = "id:session-row-pr-badge-more-tooltip";
    await app.hover("id:session-row-pr-badge-more");
    await app.clock?.runFor(400);
    expect(app.shows(list)).toBe(true);
    await app.hover("text:Make the sidebar rows faster (#420)");
    await app.clock?.runFor(1500);
    expect(app.shows(list)).toBe(true);
    await app.hover("id:session-row-pr-badge-narrow-frame");
    await app.clock?.runFor(600);
    expect(app.shows(list)).toBe(true);
    await app.clock?.runFor(400);
    expect(app.shows(list)).toBe(false);
  });
});
