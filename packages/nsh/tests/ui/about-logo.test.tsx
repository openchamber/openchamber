import { expect, test } from "nsh/test";
import { openUnit } from "../helpers/open-unit";

test("a pause restarts the seven taps; the animation releases the logo", async () => {
  const app = await openUnit("about-logo", { clock: {} });
  const visible = () => app.count("id:logo >> role:image");
  for (let tap = 0; tap < 6; tap++) await app.press("id:logo");
  await app.wait(700);
  for (let tap = 0; tap < 6; tap++) await app.press("id:logo");
  expect(visible()).toBe(1);
  await app.press("id:logo");
  expect(visible()).toBe(0);
  await app.wait(12000);
  expect(visible()).toBe(1);
});
