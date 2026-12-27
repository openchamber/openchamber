import { expect, open, test } from "nsh/test";

const openTables = async () => {
  const app = await open("./table-scroll-direction-app.tsx", { width: 800, height: 600 });
  const gap = (table: "arabic" | "english", text: string) => {
    const frame = app.layout(`id:${table}`);
    const cell = app.layout(`text:${text}`);
    if (!frame || !cell) throw new Error(`Missing ${table} table or ${text}`);
    return table === "arabic" ? frame.x + frame.width - cell.x - cell.width : cell.x - frame.x;
  };
  const resize = (width: number) => app.press(`id:width-${width}`);
  return { app, gap, resize };
};

test("a table keeps its first column at the side it reads from when the chat changes width", async () => {
  const { gap, resize } = await openTables();
  const arabic = gap("arabic", "التقارير");
  const english = gap("english", "Reports");
  expect(arabic).toBeLessThan(30);
  expect(english).toBeLessThan(30);
  for (const width of [260, 340, 260, 420]) {
    await resize(width);
    expect(Math.abs(gap("arabic", "التقارير") - arabic)).toBeLessThanOrEqual(1);
    expect(Math.abs(gap("english", "Reports") - english)).toBeLessThanOrEqual(1);
  }
});

test("a table scrolled sideways keeps its distance from the side it reads from", async () => {
  const { app, gap, resize } = await openTables();
  await app.scroll("text:التقارير", -60);
  await app.scroll("text:Reports", 60);
  const arabic = gap("arabic", "التقارير");
  const english = gap("english", "Reports");
  expect(arabic).toBeLessThan(0);
  expect(english).toBeLessThan(0);
  for (const width of [260, 340, 420]) {
    await resize(width);
    expect(Math.abs(gap("arabic", "التقارير") - arabic)).toBeLessThanOrEqual(1);
    expect(Math.abs(gap("english", "Reports") - english)).toBeLessThanOrEqual(1);
  }
});
