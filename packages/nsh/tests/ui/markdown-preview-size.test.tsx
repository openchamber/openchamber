import { expect, open, test } from "nsh/test";

test("a Markdown file preview follows the editor font size and not the interface font size", async () => {
  const app = await open("./markdown-preview-size-app.tsx", { platform: "macos", width: 900, height: 700 });
  const size = (text: string) => Math.round((app.spanStyle(`text:${text}`).fontSize ?? 0) * 10) / 10;
  const sizes = () => ["Title", "Part", "Body text", "Head", "Cell"].map(size);
  const inline = () => ["upper", "lower", "smalltext", "keycap", "raised", "Notetext"].map(size);
  const number = () => {
    const { fontSize, lineHeight } = app.spanStyle("text:2");
    return [fontSize, lineHeight].map((value) => Math.round(Number(value) * 10) / 10);
  };
  expect(sizes()).toEqual([20, 18, 14, 14, 14]);
  expect(number()).toEqual([12, 23]);
  expect(inline()).toEqual([14, 14, 14, 14, 14, 14]);
  await app.press("id:interface-150");
  await app.waitUntil(() => size("outside") === 21);
  expect(sizes()).toEqual([20, 18, 14, 14, 14]);
  expect(number()).toEqual([12, 23]);
  expect(inline()).toEqual([21, 21, 14, 14, 21, 14]);
  await app.press("id:editor-18");
  await app.waitUntil(() => size("Body text") === 20);
  expect(sizes()).toEqual([28.6, 25.7, 20, 20, 20]);
  expect(number()).toEqual([18, 33]);
  expect(inline()).toEqual([21, 21, 20, 20, 21, 20]);
});
