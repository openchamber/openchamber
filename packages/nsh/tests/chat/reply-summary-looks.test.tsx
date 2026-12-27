import { expect, open, test } from "nsh/test";

const openReply = () => open("./reply-summary-looks-app.tsx", { platform: "macos", width: 900, height: 700 });

test("a summary in a quote or an alert has the color of the text around it", async () => {
  const app = await openReply();
  const color = (text: string) => app.spanStyle(`text:${text}`).color;
  expect(color("quotefold")).toEqual(color("quotewords"));
  expect(color("alertfold")).toEqual(color("alertwords"));
  expect(color("topfold")).not.toEqual(color("quotewords"));
});

test("a heading in a summary has the heading's size and weight", async () => {
  const app = await openReply();
  const look = (text: string) => { const { fontSize, fontWeight } = app.spanStyle(`text:${text}`); return [fontSize, fontWeight]; };
  expect(look("topfold")).toEqual([14, 500]);
  expect(look("headone")).toEqual([20, 600]);
  expect(look("headthree")).toEqual([16, 600]);
});
