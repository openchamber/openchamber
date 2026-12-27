import { expect, open, test } from "nsh/test";

const openApp = () => open("./markdown-lists-app.tsx", { platform: "macos", width: 800, height: 1200 });

// React: bullets indent 1.25rem and numbers 2em, and a task's box lies in that indent.
for (const [name, size] of [["reply", 14], ["tool", 12.5]] as const) {
  test(`list text starts where React's does in ${name} text`, async () => {
    const app = await openApp();
    const box = (selector: string) => {
      const found = app.layout(`id:${name}-document >> ${selector}`);
      if (!found) throw new Error(`Missing ${selector}`);
      return found;
    };
    const left = box("text:Base").x;
    const start = (text: string) => Math.round(box(`text:${text}`).x - left);
    expect({ bullet: start("Bullet"), nested: start("Nested"), number: start("Number"), underNumber: start("Under number"), underTask: start("Under task") })
      .toEqual({ bullet: 20, nested: 40, number: size * 2, underNumber: size * 2 + 20, underTask: 40 });
    // The paragraph starts at the indent, and its first line 1 or 2 points further in.
    expect({ task: start("Task"), done: start("Done") }).toEqual({ task: 20, done: 20 });
    // This label includes the 13 points of its box.
    expect(start("Numbered task")).toBe(Math.round(0.61 * size));
  });
}

test("a task's box is 13 points wide at the start of its indent, on the side its text reads from", async () => {
  const app = await openApp();
  const reply = app.layout("id:reply-document");
  const boxes = ["Task", "Done", "Numbered task", "לעשות"].map((label) => app.layout(`id:reply-document >> role:checkbox[${label}]`));
  if (!reply) throw new Error("Missing reply");
  expect(boxes.map((box) => box && { width: box.width, height: box.height, start: Math.round(box.x - reply.x) })).toEqual([
    { width: 13, height: 13, start: 0 },
    { width: 13, height: 13, start: 0 },
    { width: 13, height: 13, start: 0 },
    { width: 13, height: 13, start: 560 - 13 },
  ]);
});

test("nested numbered lists count in letters, then in Roman numerals, right under their item's text", async () => {
  const app = await open("./markdown-lists-app.tsx", { platform: "macos", width: 800, height: 1200, host: { params: { case: "nested" } } });
  const markers = app.texts().filter((text) => /^\w+\.$/.test(text));
  expect(markers).toEqual(["1.", "a.", "i.", "ii.", "b.", "2.", "a.", "1."]);
  const middle = (text: string) => {
    const box = app.layout(`text:${text}`);
    if (!box) throw new Error(`Missing ${text}`);
    return box.y + box.height / 2;
  };
  expect(["First>Inner", "Inner>Deep", "Deep>Deeper"].map((pair) => {
    const [from, to] = pair.split(">");
    return Math.round(middle(to) - middle(from));
  })).toEqual([23, 23, 27]);
});
