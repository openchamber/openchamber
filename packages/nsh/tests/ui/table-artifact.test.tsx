import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { bulkTable, tableArtifactStates, tablePasteSample, tablePrices, tableQuoted } from "../../src/ui/table-artifact.states";
import reactDark from "../../units/table-artifact/react.dark.layout.json";
import reactLight from "../../units/table-artifact/react.light.layout.json";
import { typedKey } from "../../src/lib/typing-keys";
import { typedInCell } from "../../src/ui/table-artifact-keys";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const editable = "table-artifact-editable";
const quoted = "table-artifact-quoted";
const DOUBLE_PRESS_MS = 600;
const diskPrices = tablePrices.replace("water,1.50,90", "water,1.50,75");
const changedPrice = tablePrices.replace("tea,2.00", "tea,2.20");
const editedQuoted = "item,note\r\ntea,x\r\ncoffee,y\r\n";
const cleared = "item,price,stock\ntea,,\ncoffee,,\nwater,,\njuice,,\n";
const cell = (id: string, row: number, column: number) => `id:${id}-cell-${row}-${column}`;
const field = (id: string) => `id:${id}-editor`;

const content = (app: App, id = editable) => app.storage()[`content:${id}`];
const expectContent = async (app: App, expected: string, id = editable) => {
  await app.waitUntil(() => content(app, id) === expected);
  expect(content(app, id)).toBe(expected);
};
// The test host gives a view its own keys only on Linux.
const openTyping = () => openUnit("table-artifact", { platform: "linux" });
const replaceCell = async (app: App, id: string, row: number, column: number, value: string) => {
  await app.press(cell(id, row, column));
  await app.keyboard.press(value[0] ?? "f2");
  await app.waitFor(field(id));
  if (value.length > 1) await app.type(field(id), value.slice(1));
  await app.submit(field(id));
};

describe("TableArtifact", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state has React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("table-artifact", { colorScheme: scheme });
      for (const { id } of tableArtifactStates) {
        const target = `id:${id}`;
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(target)).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(target)?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(target)?.backgroundColor ?? null }, { id, fill: expected?.background });
        const meta = reference.nodes.find((node: { testID: string | null }) => node.testID === `${id}-meta`);
        expect(meta).toBeDefined();
        expectReactBox({ id: meta?.testID, height: app.layout(`${target}-meta`)?.height }, { id: meta?.testID, height: meta?.bounds.height });
        expectReactBox({ id: `${id}-meta`, fill: app.viewStyle(`${target}-meta`)?.backgroundColor ?? null }, {
          id: `${id}-meta`, fill: meta?.background,
        });
      }
      // NSH draws the row numbers in a column of their own, apart from the cells, and only the cells in view.
      expectReactTexts(app, reference.nodes.filter((node: { testID: string | null }) => !/-(?:row-\d+|cell-3-\d+|wide-heading-[5-9]|wide-cell-0-[5-9])$/.test(node.testID ?? "")));
    });
  }

  test("undo takes back only the edit and redo preserves the new stock from disk", async () => {
    const app = await openTyping();
    await replaceCell(app, editable, 0, 1, "2.20");
    await expectContent(app, changedPrice);
    expect(probeCount(app, `${editable}:edit`)).toBe(1);
    await app.press("id:table-artifact-disk");
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("mod+z");
    await expectContent(app, diskPrices);
    await app.keyboard.press("mod+shift+z");
    await expectContent(app, changedPrice.replace("water,1.50,90", "water,1.50,75"));
  });

  test("undo and redo leave a newer value in the same cell intact", async () => {
    const app = await openTyping();
    await replaceCell(app, editable, 0, 1, "2.20");
    await expectContent(app, changedPrice);
    await app.press("id:table-artifact-disk-same-cell");
    const fromDisk = diskPrices.replace("tea,2.00", "tea,2.50");
    await expectContent(app, fromDisk);
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("mod+z");
    expect(content(app)).toBe(fromDisk);
    await app.keyboard.press("mod+shift+z");
    expect(content(app)).toBe(fromDisk);
  });

  test("undo restores exact quoted text and CRLF one step at a time, and redo restores both edits", async () => {
    const app = await openTyping();
    await replaceCell(app, quoted, 0, 1, "x");
    await app.wait(DOUBLE_PRESS_MS);
    await replaceCell(app, quoted, 1, 1, "y");
    await expectContent(app, editedQuoted, quoted);
    await app.keyboard.press("mod+z");
    await expectContent(app, 'item,note\r\ntea,x\r\ncoffee,beans\r\n', quoted);
    await app.keyboard.press("mod+z");
    await expectContent(app, tableQuoted, quoted);
    await app.keyboard.press("mod+z");
    expect(content(app, quoted)).toBe(tableQuoted);
    await app.keyboard.press("mod+shift+z");
    await app.keyboard.press("mod+shift+z");
    await expectContent(app, editedQuoted, quoted);
  });

  test("clearing a range is one undo step and leaves the later disk change within it", async () => {
    const app = await openUnit("table-artifact");
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("shift+right");
    for (let row = 0; row < 3; row += 1) await app.keyboard.press("shift+down");
    await app.keyboard.press("delete");
    await expectContent(app, cleared);
    expect(probeCount(app, `${editable}:edit`)).toBe(1);
    await app.press("id:table-artifact-disk");
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("mod+z");
    await expectContent(app, diskPrices);
    await app.keyboard.press("mod+shift+z");
    await expectContent(app, cleared.replace("water,,", "water,,75"));
  });

  test("pasting replaces a block in a single content change with the exact field values", async () => {
    const app = await openUnit("table-artifact");
    await app.press("id:table-artifact-paste-block");
    await app.waitUntil(() => app.clipboard() === tablePasteSample);
    await app.press(cell(editable, 0, 0));
    await app.keyboard.press("mod+v");
    await expectContent(app, "item,price,stock\nlime,4.99,8\noat,2.30,5\nwater,1.50,90\njuice,2.80,12\n");
    expect(probeCount(app, `${editable}:edit`)).toBe(1);
  });

  test("bulk paste doubles the records and widens the larger and smaller tables in one edit each", async () => {
    for (const rows of [250, 1000]) {
      const app = await openUnit("table-artifact");
      const bulk = bulkTable(rows);
      await app.press(`id:table-artifact-bulk-${rows}`);
      await app.waitUntil(() => app.clipboard() === bulk.clipboard);
      await app.press(cell(editable, 0, 0));
      await app.keyboard.press("mod+v");
      await expectContent(app, bulk.edited);
      expect(probeCount(app, `${editable}:edit`)).toBe(1);
    }
  });

  test("search exposes its name and pressed state and Escape clears its filter", async () => {
    const app = await openUnit("table-artifact");
    const toggle = `id:${editable}-search`;
    const input = `id:${editable}-search-field`;
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Search in table", pressed: "false", disabled: false });
    await app.press(toggle);
    expect(app.accessibility(toggle)?.pressed).toBe("true");
    const named = `${input} >> label:Search in table`;
    expect(app.value(named)).toBe("");
    expect(app.accessibility(named)?.role).toBeUndefined();
    await app.type(input, "coffee");
    expect(app.count(cell(editable, 0, 0))).toBe(0);
    expect(app.count(cell(editable, 1, 0))).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count(input)).toBe(0);
    expect(app.count(cell(editable, 0, 0))).toBe(1);
    expect(app.accessibility(toggle)?.pressed).toBe("false");
  });

  test("read-only cells refuse editing and editors cancel or commit from the keyboard", async () => {
    const app = await openTyping();
    await app.press(cell("table-artifact-readonly", 0, 1));
    await app.keyboard.press("f2");
    expect(app.count(field("table-artifact-readonly"))).toBe(0);
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("f2");
    expect(app.accessibility(field(editable))).toMatchObject({ name: "price 2", disabled: false });
    await app.type(field(editable), "9");
    await app.keyboard.press("escape");
    expect(app.count(field(editable))).toBe(0);
    expect(probeCount(app, `${editable}:edit`)).toBe(0);
    await app.keyboard.press("x");
    await app.keyboard.press("tab");
    await expectContent(app, tablePrices.replace("tea,2.00", "tea,x"));
    await app.keyboard.press("f2");
    expect(app.accessibility(field(editable))?.name).toBe("stock 2");
  });

  test("a typed key starts a cell with the letter of the keyboard layout and leaves shortcuts alone", () => {
    expect(typedInCell(typedKey("п", false))).toEqual({ key: "п", command: false, shift: false });
    expect(typedInCell(typedKey("П", true))).toEqual({ key: "П", command: false, shift: true });
    expect(typedInCell(typedKey("Dead", false))).toBeNull();
    for (const held of ["control", "alt", "platform"] as const) {
      const event = typedKey("п", false);
      expect(typedInCell({ ...event, modifiers: { ...event.modifiers, [held]: true } })).toBeNull();
    }
  });

  test("heading sort and resize announce the labeled column", async () => {
    const app = await openUnit("table-artifact");
    const heading = `id:${editable}-heading-1`;
    const handle = `id:${editable}-resize-1`;
    expect(app.accessibility(heading)).toMatchObject({ role: "button", name: "Sort by price", disabled: false });
    expect(app.accessibility(handle)).toMatchObject({ role: "adjustable", name: "Resize column price" });
    const drawn = () => [0, 1, 2, 3]
      .map((row) => ({ row, y: app.layout(cell(editable, row, 1))?.y }))
      .filter((entry): entry is { row: number; y: number } => entry.y !== undefined)
      .sort((left, right) => left.y - right.y)
      .map((entry) => entry.row);
    await app.press(heading);
    expect(drawn()).toEqual([2, 0]);
    await app.wait(DOUBLE_PRESS_MS);
    await app.press(heading);
    expect(drawn()).toEqual([1, 3]);
    const width = app.layout(heading)?.width ?? 0;
    await app.drag(handle, { x: 28, y: 0 });
    expect(app.layout(heading)?.width).toBeGreaterThan(width);
  });

  test("range summary, chart toggle and copy report the selected values", async () => {
    const app = await openUnit("table-artifact");
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("shift+right");
    for (let row = 0; row < 3; row += 1) await app.keyboard.press("shift+down");
    expect(app.texts().join(" ")).toContain("Count 8");
    expect(app.texts().join(" ")).toContain("Sum 176.8");
    await app.keyboard.press("mod+c");
    await app.waitUntil(() => app.clipboard() === "2.00\t40\n3.50\t25\n1.50\t90\n2.80\t12");
    const toggle = `id:${editable}-chart`;
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Chart of the selection", pressed: "false" });
    await app.press(toggle);
    expect(app.accessibility(toggle)?.pressed).toBe("true");
    expect(app.count(`id:${editable}-chart-panel`)).toBe(1);
    await app.press(toggle);
    expect(app.count(`id:${editable}-chart-panel`)).toBe(0);
  });

  test("select all works with no cell selected", async () => {
    const app = await openUnit("table-artifact");
    await app.press(cell(editable, 0, 1));
    await app.keyboard.press("escape");
    await app.keyboard.press("mod+a");
    await app.waitUntil(() => app.texts().join(" ").includes("Count 12"));
  });

  test("the comment button sits above the selected cell and follows it", async () => {
    const app = await openUnit("table-artifact");
    const id = "table-artifact-details";
    const bubble = `id:${id}-comment`;
    const gap = (row: number) => {
      const [box, target] = [app.layout(bubble), app.layout(cell(id, row, 1))];
      return box && target ? target.y - (box.y + box.height) : Number.NaN;
    };
    await app.press(cell(id, 1, 1));
    await app.waitUntil(() => app.count(bubble) === 1);
    await app.waitUntil(() => gap(1) >= 0 && gap(1) < 30);
    await app.keyboard.press("down");
    await app.waitUntil(() => gap(2) >= 0 && gap(2) < 30);
  });

  test("seen cells and the supplied action report their exact targets", async () => {
    const app = await openUnit("table-artifact");
    await app.press(cell("table-artifact-details", 1, 1));
    await app.waitUntil(() => probeCount(app, "seen:1:1") === 1);
    expect(app.texts().join(" ")).toContain("תא 2:2");
    const action = "id:table-artifact-details-action";
    expect(app.accessibility(action)).toMatchObject({ role: "button", name: "פעולה" });
    await app.press(action);
    expect(probeCount(app, "details-action")).toBe(1);
  });

  test("column and row menus expose the same actions for editable and read-only data", async () => {
    const app = await openUnit("table-artifact");
    await app.rightClick(`id:${editable}-heading-1`);
    expect(app.accessibility("role:menuitem[Insert column before]")?.name).toBe("Insert column before");
    await app.press("role:menuitem[Insert column before]");
    await expectContent(app, "item,,price,stock\ntea,,2.00,40\ncoffee,,3.50,25\nwater,,1.50,90\njuice,,2.80,12\n");
    await app.rightClick(`id:${editable}-row-0`);
    expect(app.accessibility("role:menuitem[Delete row]")?.name).toBe("Delete row");
    await app.press("role:menuitem[Delete row]");
    await expectContent(app, "item,,price,stock\ncoffee,,3.50,25\nwater,,1.50,90\njuice,,2.80,12\n");
    await app.rightClick("id:table-artifact-readonly-heading-1");
    expect(app.accessibility("role:menuitem[Insert column before]")).toBeNull();
    expect(app.accessibility("role:menuitem[Freeze up to this column]")?.name).toBe("Freeze up to this column");
    await app.press("role:menuitem[Freeze up to this column]");
    await app.rightClick("id:table-artifact-readonly-heading-1");
    expect(app.accessibility("role:menuitem[Unfreeze columns]")?.name).toBe("Unfreeze columns");
  });
});
