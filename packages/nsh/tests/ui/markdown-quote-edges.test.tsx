import { expect, open, test } from "nsh/test";

const openApp = () => open("./markdown-quote-edges-app.tsx", { platform: "macos", width: 800, height: 1200 });

test("a quote's outer margin is kept where the text starts or ends with one", async () => {
  const app = await openApp();
  const edges = (id: string) => {
    const frame = app.layout(`id:${id}-frame`);
    const inner = app.layout(`id:${id}`);
    if (!frame || !inner) throw new Error(`Missing ${id}`);
    return [inner.y - frame.y, frame.y + frame.height - inner.y - inner.height].map((edge) => edge > 9);
  };
  expect({ middle: edges("middle"), opening: edges("opening"), closing: edges("closing"), code: edges("code") })
    .toEqual({ middle: [false, false], opening: [true, false], closing: [false, true], code: [false, false] });
});

test("text that grows after a quote is not parsed a second time", async () => {
  const app = await openApp();
  const parses = async () => {
    await app.press("id:count");
    return app.texts().find((text) => text.startsWith("parses"));
  };
  const before = await parses();
  expect(before).not.toBe("parses 0");
  for (let update = 0; update < 3; update += 1) await app.press("id:update");
  expect(app.texts().join("\n")).toContain("After more more more");
  expect(await parses()).toBe(before);
});
