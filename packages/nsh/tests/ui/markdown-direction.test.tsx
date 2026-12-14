import { expect, open, test } from "nsh/test";

test("in a right-to-left interface each list item and quote starts on the side its text reads from", async () => {
  const app = await open("./markdown-direction-app.tsx", { platform: "macos", width: 800, height: 600 });
  const edges = (selector: string) => {
    const box = app.layout(selector);
    if (!box) throw new Error(`Missing ${selector}`);
    return { start: box.x, end: box.x + box.width };
  };
  const text = (content: string) => edges(`id:markdown-document >> text:${content}`);
  const document = edges("id:markdown-document");

  expect(text("1.").end).toBeLessThanOrEqual(text("Користувач переходить").start);
  expect(text("2.").start).toBeGreaterThanOrEqual(text("المستخدم ينتقل").end);

  expect(text("Нотатка").start).toBeGreaterThan(document.start + 10);
  expect(Math.abs(text("Нотатка").end - document.end)).toBeLessThanOrEqual(0.5);
  expect(text("ملاحظة").end).toBeLessThan(document.end - 10);
  expect(Math.abs(text("ملاحظة").start - document.start)).toBeLessThanOrEqual(0.5);
});
