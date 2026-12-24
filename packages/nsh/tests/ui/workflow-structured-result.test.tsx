import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { workflowStructuredResultStates } from "../../src/ui/workflow-structured-result.states";
import reactDark from "../../units/workflow-structured-result/react.dark.layout.json";
import reactLight from "../../units/workflow-structured-result/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const UNIT = "workflow-structured-result";
const RECORD = "workflow-structured-result-record";
const TABLE = `${RECORD}-table-findings`;

describe("WorkflowStructuredResult", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`sections, tables and rows are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const ids = workflowStructuredResultStates.flatMap((state) => [
        `${state.id}-section-findings`,
        `${state.id}-section-notes`,
        `${state.id}-section-details`,
        `${state.id}-section-details/server`,
        `${state.id}-table-findings`,
        ...[0, 1, 2].map((index) => `${state.id}-table-findings-row-${index}`),
      ]);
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
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a record shows its facts, then a section per nested value with its count", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const text of ["summary", "routes", "42", "true", "findings", "· 3", "notes", "· 2", "details"]) expect(texts).toContain(text);
  });

  test("a table of records has a column per key and a row per record", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${TABLE}`)).toBe(1);
    expect(app.count(`id:${TABLE}-row-2`)).toBe(1);
    expect(app.texts()).toContain("/api/fs/raw");
  });

  test("a row with a detail opens it from its toggle and closes it again", async () => {
    const app = await openUnit(UNIT);
    const toggle = app.accessibility(`id:${TABLE}-row-0-toggle`);
    expect(toggle?.role).toBe("button");
    expect(toggle?.name).toBe("Details");
    expect(toggle?.expanded).toBe(false);
    await app.press(`id:${TABLE}-row-0-toggle`);
    expect(app.count(`id:${TABLE}-row-0-detail`)).toBe(1);
    expect(app.texts()).toContain("Path is not normalized before the root check.");
    await app.press(`id:${TABLE}-row-0-toggle`);
    expect(app.count(`id:${TABLE}-row-0-detail`)).toBe(0);
  });

  test("a row without a detail has no toggle", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${TABLE}-row-1-toggle`)).toBe(0);
  });

  test("a narrow result shows the table as cards", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:workflow-structured-result-cards-table-findings-card-0")).toBe(1);
  });

  test("a card starts all its values at one column", async () => {
    const app = await openUnit(UNIT);
    const starts = ["status", "severity", "lines"].map((key) => app.layout(`id:workflow-structured-result-cards-table-findings-card-0-${key}`)?.x ?? 0);
    expect(starts[0]).toBeGreaterThan(0);
    expect(new Set(starts).size).toBe(1);
  });

  test("a long text folds after 600 characters and Show all unfolds it", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("Show all");
    await app.press("id:workflow-structured-result-text-fold");
    expect(app.texts()).toContain("Show less");
  });

  test("an empty list shows a dash", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("—");
  });
});
