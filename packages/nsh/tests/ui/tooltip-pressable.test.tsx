import { expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

test("a pressable builds its content once, also after another of its props changes", async () => {
  const app = await open("./tooltip-pressable-app.tsx", { platform: "macos" });
  expect(probeCount(app, "built")).toBe(1);

  await app.press("id:press");
  expect(app.accessibility("id:press")?.name).toBe("two");
  expect(probeCount(app, "built")).toBe(1);
});
