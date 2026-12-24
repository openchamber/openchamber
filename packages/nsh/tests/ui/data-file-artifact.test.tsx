import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { DEFAULT_TABLE_ROW_CAP } from "@/components/views/files/previews/delimitedText";

import { t } from "../../src/lib/i18n";
import { dataFileArtifactCases, dataFileErrorQuery, dataFileSampleQuery } from "../../src/ui/data-file-artifact.states";
import reactDark from "../../units/data-file-artifact/react.dark.layout.json";
import reactLight from "../../units/data-file-artifact/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "data-file-artifact";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("data file artifact", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matched panels draw with React's height, fill, and status in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id } of dataFileArtifactCases()) {
        const expected: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
      const unreadable = t("filesView.artifact.data.unreadable");
      expect(app.texts()).toContain(unreadable);
      expect(reference.nodes.some((node: ReferenceRow) => node.text?.includes(unreadable))).toBe(true);
    });
  }

  test("a pending read shows loading; a failed read gives the named download fallback", async () => {
    const pending = await openCase("loading");
    await pending.waitFor(target("loading-loading-label"));
    expect(pending.texts()).toContain(t("filesView.artifact.state.loading"));
    const failed = await openCase("failed");
    await failed.waitFor(target("failed-download"));
    expect(failed.texts()).toContain(t("filesView.artifact.data.unreadable"));
    expect(failed.accessibility(target("failed-download"))?.role).toBe("button");
    await failed.press(target("failed-download"));
    expect(probeCount(failed, `${unit}-failed:download`)).toBe(1);
  });

  test("delimited input displays the cells and SQLite opens its default table", async () => {
    const csv = await openCase("csv");
    await csv.waitUntil(() => csv.texts().includes("Order A"));
    expect(csv.texts()).toContain("13");
    expect(probeCount(csv, `${unit}-csv:load:/workspace/csv.csv`)).toBe(1);
    const live = await openCase("sqlite-single");
    await live.waitFor(target("sqlite-single-query-toggle"));
    expect(live.count(target("sqlite-single-table-select"))).toBe(0);
    expect(probeCount(live, `${unit}-sqlite-single:query:SELECT * FROM "orders":none:none::${DEFAULT_TABLE_ROW_CAP}`)).toBe(1);
    const wal = await openCase("sqlite-wal");
    await wal.waitFor(target("sqlite-wal-query-toggle"));
    expect(wal.texts()).toContain(t("filesView.artifact.data.walPending"));
  });

  test("table selector changes the active table by keyboard", async () => {
    const app = await openCase("sqlite-multi");
    const selector = target("sqlite-multi-table-select");
    await app.waitFor(selector);
    expect(app.accessibility(selector)?.role).toBe("combobox");
    expect(app.accessibility(selector)?.name).toBe(t("filesView.artifact.data.table"));
    await app.press(selector);
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.texts().includes("Return A"));
    expect(probeCount(app, `${unit}-sqlite-multi:query:SELECT * FROM "returns":none:none:name,amount:${DEFAULT_TABLE_ROW_CAP}`)).toBe(1);
  });

  test("query is editable, blocked when blank, and runs with the keyboard shortcut", async () => {
    const app = await openCase("query-open");
    const query = target("query-open-query-field");
    const run = target("query-open-run");
    await app.waitFor(query);
    expect(app.accessibility(query)?.name).toBe(t("filesView.artifact.data.query"));
    expect(app.value(query)).toBe("");
    if (!headless(app)) expect(app.accessibility(query)?.role).toBe("textbox");
    expect(app.accessibility(run)?.name).toBe(t("filesView.artifact.data.run"));
    expect(app.accessibility(run)?.disabled).toBe(true);
    expect(app.accessibility(target("query-open-query-toggle"))?.pressed).toBe("true");
    await app.type(query, dataFileSampleQuery);
    expect(app.accessibility(run)?.disabled).toBe(false);
    await app.keyboard.press("mod+enter");
    expect(probeCount(app, `${unit}-query-open:query:${dataFileSampleQuery}:none:none:name,amount:${DEFAULT_TABLE_ROW_CAP}`)).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count(query)).toBe(0);
    expect(app.accessibility(target("query-open-query-toggle"))?.pressed).toBe("false");
  });

  test("a rejected query retains rows and reports the error until the panel closes", async () => {
    const app = await openCase("query-open");
    const field = target("query-open-query-field");
    await app.waitFor(field);
    await app.type(field, dataFileErrorQuery);
    await app.press(target("query-open-run"));
    expect(app.texts()).toContain("no such table: missing_table");
    expect(app.texts()).toContain("Order A");
    expect(app.accessibility(target("query-open-cancel"))?.name).toBe(t("settings.common.actions.cancel"));
    await app.press(target("query-open-cancel"));
    await app.press(target("query-open-query-toggle"));
    expect(app.texts()).not.toContain("no such table: missing_table");
    expect(app.value(field)).toBe(dataFileErrorQuery);
  });

  test("a truncated result sends its sort column and direction back to the adapter", async () => {
    const app = await openCase("sqlite-truncated");
    const sort = `label:${t("filesView.artifact.table.sortBy", { column: "value" })}`;
    await app.waitFor(sort);
    await app.press(sort);
    expect(probeCount(app, `${unit}-sqlite-truncated:query:SELECT * FROM "samples":0:ascending:value:${DEFAULT_TABLE_ROW_CAP}`)).toBe(1);
  });

  test("changing the file abandons a pending query and closes the database", async () => {
    const app = await openCase("query-open");
    await app.waitFor(target("query-open-query-field"));
    await app.type(target("query-open-query-field"), "SELECT pending");
    await app.press(target("query-open-run"));
    expect(app.accessibility(target("query-open-run"))?.disabled).toBe(true);
    await app.press(target("query-open-replace"));
    await app.waitUntil(() => probeCount(app, `${unit}-query-open:closed:/workspace/query-open.sqlite`) === 1);
    expect(app.count(target("query-open-query-field"))).toBe(0);
    expect(probeCount(app, `${unit}-query-open:load:/workspace/replacement.csv`)).toBe(1);
  });
});
