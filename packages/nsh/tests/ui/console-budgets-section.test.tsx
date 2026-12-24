import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { currentIntlLocale, t } from "../../src/lib/i18n";
import { NumberFormat } from "../../src/lib/i18n/intl";
import { consoleBudgetsSectionStates } from "../../src/ui/console-budgets-section.states";
import reactDark from "../../units/console-budgets-section/react.dark.layout.json";
import reactLight from "../../units/console-budgets-section/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const states = [...consoleBudgetsSectionStates];
const ALL = "console-budgets-section-all";
const usd = (amount: number) => new NumberFormat(currentIntlLocale(), { style: "currency", currency: "USD" }).format(amount);
const reads = (app: Awaited<ReturnType<typeof openUnit>>, id: string, text: string) => app.shows(`id:${id}`) && app.accessibility(`id:${id}`)?.name === text;

/** A state's height without the texts of its budgets, which wrap in the narrow state. */
function heightAroundBudgets(state: string, ids: readonly string[], heightOf: (id: string) => number | undefined) {
  const budgets = ids.filter((id) => id.startsWith(`${state}-budget-`) && id.endsWith("-label")).map((id) => id.slice(0, -"-label".length));
  return heightAroundTexts(heightOf(state), budgets.flatMap((budget) => [
    { height: heightOf(`${budget}-label`), line: 20 },
    { height: heightOf(`${budget}-sharing`), line: 18 },
    { height: Math.max(heightOf(`${budget}-reset`) ?? 0, heightOf(`${budget}-spent`) ?? 0), line: 17 },
  ]));
}

describe("ConsoleBudgetsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("console-budgets-section", { colorScheme: scheme });
      const ids = react.nodes.flatMap(({ testID }: { testID: string | null }) => (testID ? [testID] : []));
      const reactHeight = (id: string) => react.nodes.find((node: { testID: string | null }) => node.testID === id)?.bounds.height;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: heightAroundBudgets(id, ids, (part) => app.layout(`id:${part}`)?.height), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: heightAroundBudgets(id, ids, reactHeight), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("console-budgets-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("each budget kind is named as React names it", async () => {
    const app = await openUnit("console-budgets-section");
    expect(reads(app, `${ALL}-budget-all-label`, t("settings.usage.consoleBudgets.kind.all"))).toBe(true);
    expect(reads(app, `${ALL}-budget-vendors-price-label`, t("settings.usage.consoleBudgets.kind.vendorsPriceEach", { vendors: "Google", price: usd(2.5) }))).toBe(true);
    expect(reads(app, `${ALL}-budget-price-label`, t("settings.usage.consoleBudgets.kind.price", { price: usd(10) }))).toBe(true);
    expect(reads(app, `${ALL}-budget-models-label`, t("settings.usage.consoleBudgets.kind.modelsEachMore", { models: "claude-opus, gpt-large", count: 2 }))).toBe(true);
    expect(reads(app, `${ALL}-budget-models-two-label`, "claude-opus, gpt-large")).toBe(true);
    expect(reads(app, `${ALL}-budget-reached-label`, t("settings.usage.consoleBudgets.kind.each"))).toBe(true);
  });

  test("the reset time and the spending wrap inside a narrow row", async () => {
    const app = await openUnit("console-budgets-section");
    const row = "id:console-budgets-section-narrow-budget-vendors";
    const box = app.layout(row);
    const spent = app.layout(`${row}-spent`);
    if (!box || !spent) throw new Error("The narrow budget has no box");
    expect(spent.x + spent.width).toBeLessThanOrEqual(box.x + box.width);
  });

  test("sharing names you, the group or the workspace", async () => {
    const app = await openUnit("console-budgets-section");
    expect(reads(app, `${ALL}-budget-all-sharing`, t("settings.usage.consoleBudgets.sharing.you"))).toBe(true);
    expect(reads(app, `${ALL}-budget-vendors-sharing`, t("settings.usage.consoleBudgets.sharing.everyone", { workspace: "Acme Platform Team" }))).toBe(true);
    expect(reads(app, "console-budgets-section-no-workspace-budget-vendors-sharing", t("settings.usage.consoleBudgets.sharing.everyoneWorkspace"))).toBe(true);
  });

  test("the amount left, or reached in the error color, and the spend of the limit", async () => {
    const app = await openUnit("console-budgets-section");
    const left = t("settings.usage.consoleBudgets.left", { amount: usd(75) });
    const reached = t("settings.usage.consoleBudgets.reached");
    expect(reads(app, `${ALL}-budget-all-left`, left)).toBe(true);
    expect(reads(app, `${ALL}-budget-reached-left`, reached)).toBe(true);
    expect(app.spanStyle(`text:${reached} >> nth=0`).color).not.toBe(app.spanStyle(`text:${left} >> nth=0`).color);
    expect(reads(app, `${ALL}-budget-all-spent`, t("settings.usage.consoleBudgets.spentOf", { spent: usd(25), limit: usd(100) }))).toBe(true);
  });
});
