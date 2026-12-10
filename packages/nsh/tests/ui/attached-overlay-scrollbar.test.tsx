import { expect, test } from "nsh/test";
import { openUnit } from "../helpers/open-unit";

test("the popup track follows the scroll view below its fixed header", async () => {
  const app = await openUnit("attached-overlay-scrollbar");
  const target = app.layout("id:target");
  const track = app.layout("id:bar");
  expect(target && track && track.y - target.y).toBe(8);
  expect(target && track && target.height - track.height).toBe(16);
  expect(target && track && track.x + track.width - target.x).toBe(target?.width);
});
