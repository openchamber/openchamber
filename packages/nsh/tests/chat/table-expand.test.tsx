import { expect, open, test } from "nsh/test";

const openTable = (room: number) => open("./table-expand-app.tsx", { platform: "macos", width: 1200, height: 600, host: { params: { room: String(room) } } });
const COPY = "label:Copy table";
const EXPAND = "label:Expand table to chat width";
const FIT = "label:Fit table to message width";

test("a wide table offers the chat's width from the same room as in React", async () => {
  const app = await openTable(767);
  await app.waitFor(EXPAND);
  const copy = app.layout(COPY);
  await app.press(EXPAND);
  await app.waitFor(FIT);
  expect(app.layout(COPY)).toEqual(copy);
  await app.press(FIT);
  await app.waitFor(EXPAND);
  expect(app.layout(COPY)).toEqual(copy);
});

test("a chat with too little room beside the messages offers no wider table", async () => {
  const app = await openTable(766);
  await app.waitFor(COPY);
  expect(app.count(EXPAND)).toBe(0);
});
