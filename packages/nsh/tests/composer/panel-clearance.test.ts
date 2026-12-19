import { expect, test } from "nsh/test";

import { createPanelClearance } from "../../src/app/composer/panel-clearance";

test("the column keeps room for the tallest open panel and gives it back when the last one closes", () => {
  const reported: ({ clearance: number; tailReserve: number } | null)[] = [];
  const publish = createPanelClearance((clearance) => reported.push(clearance));
  publish("form", { clearance: 120, tailReserve: 200 });
  publish("permission", { clearance: 180, tailReserve: 180 });
  publish("permission", null);
  publish("form", null);
  expect(reported).toEqual([
    { clearance: 120, tailReserve: 200 },
    { clearance: 180, tailReserve: 200 },
    { clearance: 120, tailReserve: 200 },
    null,
  ]);
});
