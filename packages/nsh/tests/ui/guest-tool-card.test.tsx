import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { guestToolCardStates } from "../../src/ui/guest-tool-card.states";
import reactDark from "../../units/guest-tool-card/react.dark.layout.json";
import reactLight from "../../units/guest-tool-card/react.light.layout.json";
import { expectReactTexts, inCapitals } from "../helpers/react-text";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const states = guestToolCardStates;
const PARTS = ["header", "status", "body", "title", "field", "field-0", "field-1", "field-2", "link", "list", "row-0", "row-1", "row-2", "more"];
const behavior = () => openUnit("guest-tool-card", {}, { behavior: "true" });

describe("GuestToolCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-tool-card", { colorScheme: scheme });
      const taller = new Map<string, number>();
      for (const state of states) {
        if (state.result.kind !== "card") continue;
        const { title, fields } = state.result.card;
        const bounds = (index: number) => react.nodes.find((node) => node.testID === `${state.id}-field-${index}`)?.bounds;
        const check = (id: string, around: Parameters<typeof expectReactHeightAroundLines>[3]) => {
          const difference = expectReactHeightAroundLines(app, react.nodes, id, around);
          taller.set(id, difference);
          return difference;
        };
        const parts = title === null ? [] : [check(`${state.id}-title`, { lines: [20] })];
        if (fields.length > 0) {
          const rows = new Map<number, { nsh: number; react: number }>();
          fields.forEach((_, index) => {
            const field = bounds(index);
            if (!field) throw new Error(`React layout is missing field ${index} of ${state.id}`);
            const difference = check(`${state.id}-field-${index}`, { lines: [18] });
            const row = rows.get(field.y) ?? { nsh: 0, react: 0 };
            rows.set(field.y, { nsh: Math.max(row.nsh, field.height + difference), react: Math.max(row.react, field.height) });
          });
          parts.push(check(`${state.id}-field`, { inside: [...rows.values()].map((row) => row.nsh - row.react) }));
        }
        if (parts.length > 0) check(state.id, { inside: [check(`${state.id}-body`, { inside: parts })] });
      }
      const heightOf = (id: string) => {
        const height = app.layout(`id:${id}`)?.height;
        return height == null ? height : height - (taller.get(id) ?? 0);
      };
      for (const state of states) {
        const required = [state.id];
        if (state.withOpener && state.result.kind === "card") required.push(`${state.id}-open`);
        if (state.withOpener && state.result.kind === "list") {
          state.result.rows.forEach((row, index) => {
            if (row.open) required.push(`${state.id}-row-${index}-open`);
          });
        }
        for (const id of required) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          if (!expected) throw new Error(`React layout is missing ${id}`);
          expectReactBox({ id: id, height: heightOf(id) }, { id: id, height: expected.bounds.height });
        }
      }
      for (const id of states.flatMap((state) => PARTS.map((name) => `${state.id}-${name}`))) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: heightOf(id), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("guest-tool-card");
    const labels = new Set(states.flatMap(({ result }) => (result.kind === "card" ? result.card.fields.map(({ label }) => label) : [])));
    expectReactTexts(app, inCapitals(reactLight.nodes, [...labels]), []);
  });

  test("a card without a body has no divider under its header, a list says how many rows it hides", async () => {
    const app = await openUnit("guest-tool-card");
    expect(app.count("id:guest-card-header-body")).toBe(0);
    expect(app.count("id:guest-card-title-header")).toBe(0);
    expect(app.texts()).toContain(t("chat.toolPart.moreRows", { count: 4 }));
    expect(app.count("id:guest-list-wide-more")).toBe(0);
  });

  test("a row leads with its field when it has no title, and shows the field beside the title only when wide", async () => {
    const app = await openUnit("guest-tool-card");
    expect(app.texts()).toContain("fix/terminal-title");
    expect(app.count("id:guest-list-row-1 >> text:Lee Park")).toBe(0);
    expect(app.count("id:guest-list-wide-row-1 >> text:Lee Park")).toBe(1);
  });

  test("without an opener there is no open button", async () => {
    const app = await openUnit("guest-tool-card");
    expect(app.count("id:guest-card-full-open")).toBe(0);
    expect(app.count("id:guest-list-row-0-open")).toBe(0);
  });

  test("the card's open button opens its item once", async () => {
    const app = await behavior();
    expect(app.accessibility("id:guest-card-opener-open")).toMatchObject({ role: "button", name: "Show in panel", disabled: false });
    await app.press("id:guest-card-opener-open");
    expect(probeCount(app, "guest-card-opener:open:ENG-1842")).toBe(1);
  });

  for (const key of ["enter", "space"]) {
    test(`Tab and ${key} open the focused card's item once`, async () => {
      const app = await behavior();
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, "guest-card-opener:open:ENG-1842")).toBe(1);
      expect(probeCount(app, "guest-list-opener:open:ENG-1840")).toBe(0);
    });
  }

  test("a row's open button is named by the action and the row, and opens that row's item", async () => {
    const app = await behavior();
    expect(app.accessibility("id:guest-list-opener-row-1-open")?.name).toBe("Show in panel: ENG-1841");
    await app.press("id:guest-list-opener-row-1-open");
    expect(probeCount(app, "guest-list-opener:open:ENG-1841")).toBe(1);
    expect(probeCount(app, "guest-list-opener:open:ENG-1840")).toBe(0);
  });
});
