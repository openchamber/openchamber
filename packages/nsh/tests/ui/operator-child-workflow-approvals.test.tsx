import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { operatorChildWorkflowApprovalsStates } from "../../src/ui/operator-child-workflow-approvals.states";
import reactDark from "../../units/operator-child-workflow-approvals/react.dark.layout.json";
import reactLight from "../../units/operator-child-workflow-approvals/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const base = "operator-child-workflow-approvals-base";
const nested = "operator-child-workflow-approvals-nested";
const readyText = "Запропоновано в Робочий чат";
const openFixture = async (colorScheme: "light" | "dark" = "light", interactive = false) => {
  const app = await openUnit("operator-child-workflow-approvals", { colorScheme }, interactive ? { interactive: "1" } : {});
  await app.waitUntil(() => app.texts().includes(readyText));
  return app;
};

describe("OperatorChildWorkflowApprovals", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      for (const { id, hasColumn, shown } of operatorChildWorkflowApprovalsStates) {
        const column = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(Boolean(column)).toBe(hasColumn);
        // An empty column has no height, and NSH does not count a view without one.
        const drawn = (column?.bounds.height ?? 0) > 0;
        expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: Number(drawn) });
        const tags = [`${id}-frame`, ...(drawn ? [id] : []), ...shown.map((run) => `${id}-${run}-proposer`)];
        for (const tag of tags) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === tag);
          if (!expected) throw new Error(`Missing React layout node: ${tag}`);
          expectReactBox({ id: tag, height: app.layout(`id:${tag}`)?.height, fill: app.viewStyle(`id:${tag}`)?.backgroundColor ?? null }, {
            id: tag, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openFixture();
    const texts = app.texts();
    expectReactTexts(app, reactLight.nodes);
    expect(texts).toContain("Запропоновано в Сесія без назви");
    expect(texts).toContain("Огляд змін");
  });

  test("the child card exposes the open, approve and decline buttons with their React names", async () => {
    const app = await openFixture();
    for (const [part, label] of [
      ["name", "Відкрити Огляд змін на панелі Воркфлоу"],
      ["approve", "Запустити воркфлоу"],
      ["decline", "Не запускати"],
    ]) {
      expect(app.accessibility(`id:${base}-review-card-${part}`)).toMatchObject({ role: "button", name: label });
    }
  });

  test("keeps each pending run under its proposing child in breadth-first order", async () => {
    const app = await openFixture();
    const top = (runId: string) => app.layout(`id:${nested}-${runId}-proposer`)?.y ?? -1;
    expect(top("first")).toBeGreaterThanOrEqual(0);
    expect(top("second")).toBeGreaterThan(top("first"));
    expect(top("nested")).toBeGreaterThan(top("second"));
    const texts = app.texts();
    expect(texts.filter((text) => text === "Запропоновано в Перший чат")).toHaveLength(2);
    for (const name of ["Перевірка файлів", "Перевірка тестів", "Перевірка результату"]) {
      expect(texts).toContain(name);
    }
    for (const name of ["Власна пропозиція", "Пропозиція зі звичайного чату", "Пропозиція з відгалуження", "Прихована пропозиція", "Відхилений запуск", "Поточний запуск"]) {
      expect(texts).not.toContain(name);
    }
    expect(app.accessibility(`id:${base}-review-proposer`)?.role ?? null).not.toBe("button");
  });

  test("removes the card when the child run is declined and preserves other children", async () => {
    const app = await openFixture("light", true);
    expect(app.texts()).toContain("Огляд змін");
    await app.host.send("operator-child-workflow-approvals:declined");
    expect(app.count(`id:${base}-review-proposer`)).toBe(0);
    expect(app.layout(`id:${base}`)).toBeNull();
    expect(app.texts()).not.toContain("Огляд змін");
    expect(app.texts()).toContain("Перевірка результату");
  });

  test("keeps a known pending approval while a refresh loads or fails", async () => {
    const app = await openFixture();
    expect(app.texts()).toContain("Збережена пропозиція");
    expect(app.texts()).toContain("Пропозиція після помилки");
  });
});
