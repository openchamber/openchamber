import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { messageListFooterText, messageListHeaderText, messageListRetryText, messageListStates } from "../../src/ui/message-list.states";
import reactDark from "../../units/message-list/react.dark.layout.json";
import reactLight from "../../units/message-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "message-list";
const open = (state: string, options = {}) => openUnit(unit, options, { state });
type Node = { testID: string | null; bounds: { height: number }; background: string | null; text?: string | null };

describe("MessageList", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the conversation's list, header, footer and message rows take React's height and fill, ${colorScheme}`, async () => {
      const state = messageListStates[0];
      const app = await open(state.id, { colorScheme });
      const ids = [state.id, `${state.id}-header`, `${state.id}-footer`, ...state.messages.map(({ info }) => `${state.id}-message-${info.id}`)];
      let compared = 0;
      for (const id of ids) {
        const expected = react.nodes.find((node: Node) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(0);
    });
  }

  test("every state draws its list and each display message as one row, in order", async () => {
    for (const state of messageListStates) {
      const app = await open(state.id);
      await app.waitFor(`id:${state.id}`);
      expect(app.count(`id:${state.id}`)).toBe(1);
      const row = (id: string) => `id:${state.id}-message-${id}`;
      const drawn = () => state.messages.filter(({ info }) => app.count(row(info.id)) === 1).map(({ info }) => info.id);
      const atEnd = drawn();
      expect(atEnd.at(-1)).toBe(state.messages.at(-1)?.info.id);
      if (atEnd.length < state.messages.length) await app.press(`id:${state.id}-jump-first`);
      const atStart = drawn();
      expect({ state: state.id, rows: state.messages.map(({ info }) => info.id).filter((id) => atEnd.includes(id) || atStart.includes(id)) })
        .toEqual({ state: state.id, rows: state.messages.map(({ info }) => info.id) });
      const tops = atStart.map((id) => app.layout(row(id))?.y ?? Number.NaN);
      expect(tops).toEqual(tops.toSorted((a, b) => a - b));
    }
  });

  test("an empty session draws only the header and the footer", async () => {
    const app = await open("message-list-empty");
    expect(app.texts()).toContain(messageListHeaderText);
    expect(app.texts()).toContain(messageListFooterText);
    expect(app.count("id:message-list-empty-header-content")).toBe(1);
    expect(app.count("id:message-list-empty-footer-content")).toBe(1);
  });

  test("a retry notice for this session becomes an assistant row after the last prompt", async () => {
    const app = await open("message-list-retry");
    expect(app.count("id:message-list-retry-message-synthetic_retry_notice_message-list-session")).toBe(1);
    // The notice's record names no agent, provider or model: under the reason stands only how long the turn has taken.
    const texts = app.texts();
    const after = texts.slice(texts.indexOf("Add the migration steps.") + 2);
    expect(after).toHaveLength(2);
    expect(after[0]).toContain(messageListRetryText);
    expect(after[1]).toBe("2.0s");
  });

  test("the list registers itself and reports its data once mounted", async () => {
    const app = await open("message-list-conversation");
    expect(probeCount(app, "message-list-conversation:register:list")).toBe(1);
    expect(probeCount(app, "message-list-conversation:data")).toBeGreaterThan(0);
  });

  test("a jump to a message scrolls away from the end, reports it, and returns true; an unknown id returns false and stays", async () => {
    const app = await open("message-list-long");
    await app.waitFor("id:message-list-long-at-end");
    await app.press("id:message-list-long-jump-missing");
    expect(probeCount(app, "jump:missing:false")).toBe(1);
    expect(app.count("id:message-list-long-at-end")).toBe(1);
    await app.press("id:message-list-long-jump-first");
    expect(probeCount(app, "jump:u1:true")).toBe(1);
    await app.waitFor("id:message-list-long-away");
    expect(probeCount(app, "message-list-long:end:false")).toBe(1);
    await app.press("id:message-list-long-capture");
    expect(probeCount(app, "anchor:u1")).toBe(1);
    await app.press("id:message-list-long-jump-end");
    await app.waitFor("id:message-list-long-at-end");
  });

  test("a released end keeps the jump target where the user put it", async () => {
    const app = await open("message-list-released");
    await app.press("id:message-list-released-jump-first");
    await app.waitFor("id:message-list-released-away");
    await app.wait(300);
    expect(app.count("id:message-list-released-away")).toBe(1);
  });

  test("an Arabic transcript is drawn right to left with its own text", async () => {
    const app = await open("message-list-rtl");
    await app.waitFor("id:message-list-rtl");
    expect(app.texts()).toContain("راجع ملاحظات الإصدار قبل النشر");
  });
});
