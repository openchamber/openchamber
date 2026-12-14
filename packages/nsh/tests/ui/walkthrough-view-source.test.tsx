import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { WALKTHROUGH_ROOT, WALKTHROUGH_VIEW_ID } from "../../src/ui/walkthrough-view.states";
import { openUnit, probeCount } from "../helpers/open-unit";

const part = (name: string) => `id:${WALKTHROUGH_VIEW_ID}-${name}`;
const openState = (state: string) => openUnit(WALKTHROUGH_VIEW_ID, {}, { state });

test("choosing pull requests before one is picked tells the review it waits for a source, so it stops acting on the earlier review", async () => {
  const app = await openState("empty");
  expect(probeCount(app, `pending:${WALKTHROUGH_ROOT}`)).toBe(0);
  await app.press(part("source"));
  await app.press(part("scope-pr"));
  await app.waitUntil(() => probeCount(app, `pending:${WALKTHROUGH_ROOT}`) > 0);
  expect(probeCount(app, `read:${WALKTHROUGH_ROOT}:pr`)).toBe(0);
});

test("a review the model can't fit opens on React's blocker text", async () => {
  const app = await openState("blocked");
  await app.waitFor(`text:${t("walkthrough.blocked.contextTooSmall.title")}`);
});
