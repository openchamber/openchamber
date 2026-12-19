import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { WAITING_PAGES, WAITING_SESSION_TITLE, waitingAnswersFrames } from "../../src/ui/waiting-answers-list.states";
import reactDark from "../../units/waiting-answers-list/react.dark.layout.json";
import reactLight from "../../units/waiting-answers-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = waitingAnswersFrames.flatMap((frame) => [
  frame.id,
  ...WAITING_PAGES.flatMap((page) => [`${frame.id}-page-${page.callId}`, `${frame.id}-page-${page.callId}-open`, `${frame.id}-page-${page.callId}-meta`]),
]);

describe("WaitingAnswersSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every page is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("waiting-answers-list", { colorScheme: scheme });
      expect(react.nodes.some((node: { testID: string | null }) => node.testID === "waiting-answers")).toBe(true);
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
    const app = await openUnit("waiting-answers-list");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the section is a region named by its caption, each page a tile with its title, session and sending time", async () => {
    const app = await openUnit("waiting-answers-list");
    expect(app.accessibility("id:waiting-answers")).toMatchObject({ role: "region", name: t("chat.sharePage.waiting.caption") });
    const texts = app.texts();
    expect(texts).toContain("Lunch plan");
    expect(texts).toContain(t("chat.htmlRender.untitled"));
    expect(texts).toContain(WAITING_SESSION_TITLE);
    expect(texts.some((text) => text.startsWith(t("chat.sharePage.waiting.sentOn", { date: "" }).trim()))).toBe(true);
  });

  test("Open chat opens that page's session once", async () => {
    const app = await openUnit("waiting-answers-list");
    await app.press("id:waiting-answers-page-call-2-open");
    expect(probeCount(app, "waiting-answers:open:ses_other")).toBe(1);
    expect(probeCount(app, "waiting-answers:open:ses_waiting")).toBe(0);
  });

  test("nothing is drawn when there is nothing waiting or the feature is off", async () => {
    const empty = await openUnit("waiting-answers-list", {}, { empty: "true" });
    expect(empty.count("id:waiting-answers")).toBe(0);
    const off = await openUnit("waiting-answers-list", {}, { turnedOff: "true" });
    expect(off.count("id:waiting-answers")).toBe(0);
  });
});
