import { expect, open, test } from "nsh/test";

const openApp = () => open("./markdown-strong-app.tsx", { platform: "macos", width: 800, height: 1600 });

test("bold text is heavier inside semibold headings and table headers than in prose", async () => {
  const app = await openApp();
  for (const name of ["tool", "streamed"]) {
    const weight = (place: string) => app.spanStyle(`text:${name} ${place}`).fontWeight;
    expect({
      heading: weight("heading"), quotedHeading: weight("inner title"), header: weight("header"),
      prose: weight("prose"), quote: weight("quote"), cell: weight("cell"),
    }).toEqual({ heading: 900, quotedHeading: 900, header: 900, prose: 700, quote: 700, cell: 700 });
  }
});

test("bold text in reasoning keeps the weight of the text around it", async () => {
  const app = await openApp();
  const weight = (place: string) => app.spanStyle(`text:reasoning ${place}`).fontWeight;
  expect({ heading: weight("heading"), header: weight("header"), prose: weight("prose") }).toEqual({ heading: 600, header: 600, prose: 400 });
});

test("bold text takes a quote's color, and a heading in the quote keeps the heading's", async () => {
  const app = await openApp();
  const color = (text: string) => app.spanStyle(`text:${text}`).color;
  expect(color("tool quote")).toBe(color("tool said "));
  expect(color("tool quote")).not.toBe(color("tool prose"));
  expect(color("tool inner title")).toBe(color("tool heading"));
});
