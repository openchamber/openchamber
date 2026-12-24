import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { quoteCommentMenuStates, quoteMenuTestID } from "../../src/ui/quote-comment-menu.states";
import reactDark from "../../units/quote-comment-menu/react.dark.layout.json";
import reactLight from "../../units/quote-comment-menu/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const menu = (state: string, part?: string) => `id:${quoteMenuTestID(state)}${part ? `-${part}` : ""}`;
const only = (state: string) => openUnit("quote-comment-menu", {}, { only: state });

const save = (state: string) => menu(state, "input-save");
const cancel = () => `label:${t("inlineComment.actions.cancel")}`;

const pressOutside = (app: App) => app.touch([{ id: 1, actions: [
  { type: "down", target: "id:quote-comment-menu-base-frame", position: { x: 8, y: 8 } },
  { type: "up" },
] }]);

describe("QuoteCommentMenu against React", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state frame and its menu pill is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("quote-comment-menu", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of quoteCommentMenuStates) {
        const menuID = quoteMenuTestID(id);
        for (const testID of [`${id}-frame`, id, menuID, `${menuID}-button`]) {
          const reactID = testID === `${menuID}-button` ? `${menuID}-comment` : testID;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === reactID);
          if (!expected) continue;
          compared += 1;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
      expect(compared).toBeGreaterThanOrEqual(quoteCommentMenuStates.length * 3);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("quote-comment-menu");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

describe("QuoteCommentMenu", () => {
  test("starts as the comment pill, and the pill opens the comment field once", async () => {
    const app = await only("quote-comment-menu-base");
    expect(app.shows(menu("quote-comment-menu-base", "button"))).toBe(true);
    expect(app.texts()).toContain(t("chat.textSelection.actions.comment"));
    expect(app.count(menu("quote-comment-menu-base", "input"))).toBe(0);
    await app.press(menu("quote-comment-menu-base", "button"));
    await app.waitFor(menu("quote-comment-menu-base", "input"));
    expect(probeCount(app, "quote-comment-menu-base:open")).toBe(1);
    expect(app.count(menu("quote-comment-menu-base", "button"))).toBe(0);
  });

  test("a press outside the menu closes it while nothing is written", async () => {
    const app = await only("quote-comment-menu-base");
    await pressOutside(app);
    expect(probeCount(app, "quote-comment-menu-base:close")).toBe(1);
    expect(probeCount(app, "quote-comment-menu-base:dirty:false")).toBe(0);
  });

  test("text in the field reports dirty once and keeps the menu open on a press outside", async () => {
    const app = await only("quote-comment-menu-base");
    await app.press(menu("quote-comment-menu-base", "button"));
    await app.waitFor(menu("quote-comment-menu-base", "input"));
    await app.type(menu("quote-comment-menu-base", "input"), "Check");
    await app.type(menu("quote-comment-menu-base", "input"), " this");
    expect(probeCount(app, "quote-comment-menu-base:dirty:true")).toBe(1);
    await pressOutside(app);
    expect(probeCount(app, "quote-comment-menu-base:close")).toBe(0);
    expect(app.shows(menu("quote-comment-menu-base", "input"))).toBe(true);
  });

  test("spaces alone do not make the comment dirty", async () => {
    const app = await only("quote-comment-menu-base");
    await app.press(menu("quote-comment-menu-base", "button"));
    await app.type(menu("quote-comment-menu-base", "input"), "   ");
    expect(probeCount(app, "quote-comment-menu-base:dirty:true")).toBe(0);
  });

  test("cancel clears dirty and closes", async () => {
    const app = await only("quote-comment-menu-base");
    await app.press(menu("quote-comment-menu-base", "button"));
    await app.type(menu("quote-comment-menu-base", "input"), "Check");
    await app.press(cancel());
    expect(probeCount(app, "quote-comment-menu-base:dirty:false")).toBe(1);
    expect(probeCount(app, "quote-comment-menu-base:close")).toBe(1);
  });

  test("without a composer to receive it, saving closes the menu and adds nothing", async () => {
    const app = await only("quote-comment-menu-base");
    await app.press(menu("quote-comment-menu-base", "button"));
    await app.type(menu("quote-comment-menu-base", "input"), "Check");
    await app.press(save("quote-comment-menu-base"));
    expect(probeCount(app, "quote-comment-menu-base:close")).toBe(1);
    expect(probeCount(app, "quote-comment-menu-base:focusChatInput")).toBe(0);
  });

  test("saving adds the quote as a file-quote draft with the trimmed text, focuses the composer and closes", async () => {
    const app = await only("quote-comment-menu-added");
    await app.press(menu("quote-comment-menu-added", "button"));
    await app.type(menu("quote-comment-menu-added", "input"), "  Check this against Q2  ");
    await app.press(save("quote-comment-menu-added"));
    const expected = JSON.stringify({
      target: { directory: "/workspace/openchamber", sessionKey: "ses_fixture" },
      draft: {
        source: "file-quote",
        fileLabel: "reports/q3-summary.xlsx",
        startLine: 0,
        endLine: 0,
        code: "Revenue grew 12% in the third quarter",
        language: "",
        text: "Check this against Q2",
      },
    });
    expect(probeCount(app, `quote-comment-menu-added:addDraft:${expected}`)).toBe(1);
    await app.waitUntil(() => probeCount(app, "quote-comment-menu-added:focusChatInput") === 1);
    expect(probeCount(app, "quote-comment-menu-added:dirty:false")).toBe(1);
    expect(probeCount(app, "quote-comment-menu-added:close")).toBe(1);
  });

  test("when the composer has no room, the menu stays open and nothing is focused", async () => {
    const app = await only("quote-comment-menu-no-room");
    await app.press(menu("quote-comment-menu-no-room", "button"));
    await app.type(menu("quote-comment-menu-no-room", "input"), "Check");
    await app.press(save("quote-comment-menu-no-room"));
    expect(app.storage()["__probe__"]?.includes("quote-comment-menu-no-room:addDraft:")).toBe(true);
    expect(probeCount(app, "quote-comment-menu-no-room:close")).toBe(0);
    expect(probeCount(app, "quote-comment-menu-no-room:focusChatInput")).toBe(0);
    expect(app.shows(menu("quote-comment-menu-no-room", "input"))).toBe(true);
  });
});
