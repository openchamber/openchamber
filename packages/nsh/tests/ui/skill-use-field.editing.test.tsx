import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

test("a slow switch on leaves the skill opened meanwhile as it was", async () => {
  const id = "skill-use-field-off";
  const app = await openUnit("skill-use-field", {}, { state: id, locale: "en", moves: "true" });
  await app.press(`id:${id}-manual`);
  await app.waitUntil(() => app.accessibility(`id:${id}-auto`)?.disabled === false);
  expect(probeCount(app, `${id}:switch:review:true:/workspace/off`)).toBe(1);
  expect(probeCount(app, `${id}:manual:true`)).toBe(0);
});
