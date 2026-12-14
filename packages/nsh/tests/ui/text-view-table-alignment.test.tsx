import { expect, open, test } from "nsh/test";

test("TextView centers short headings and body text beside multiline cells", async () => {
  const app = await open("./text-view-table-alignment-app.tsx", { width: 400, height: 400 });
  const textBox = (text: string) => {
    const box = app.layout(`text:${text}`);
    if (!box) throw new Error(`Missing table text: ${text}`);
    return box;
  };
  for (const [short, long] of [
    ["Header", "A heading with words that span several lines"],
    ["Brief", "A body cell with enough words to wrap onto multiple lines"],
  ]) {
    const single = textBox(short);
    const wrapped = textBox(long);
    expect(wrapped.height).toBeGreaterThan(single.height + 10);
    expect(Math.abs(single.y + single.height / 2 - wrapped.y - wrapped.height / 2)).toBeLessThanOrEqual(1);
  }
});
