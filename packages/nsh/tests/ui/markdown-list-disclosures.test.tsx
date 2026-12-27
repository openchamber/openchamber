import { expect, open, test } from "nsh/test";

test("a disclosure in a list item stands 12 px from what is around it", async () => {
  const app = await open("./markdown-list-disclosures-app.tsx", { platform: "macos", width: 800, height: 1200 });
  const height = (id: string) => app.layout(`id:${id}`)?.height ?? Number.NaN;
  const line = (height("plain") - 4) / 2;
  const summary = height("top") - 2 * line - 2 * 10.4;
  expect(Math.abs(height("tight") - (3 * line + 3 * summary + 5 * 12))).toBeLessThan(3);
});
