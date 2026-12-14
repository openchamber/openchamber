import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { openUnit } from "../helpers/open-unit";

describe("WalkthroughBlocker without lifted text", () => {
  test("without lifted text the blocker writes React's own title and description", async () => {
    const app = await openUnit("walkthrough-blocker", { height: 4000 });
    await app.waitFor("id:walkthrough-blocker-own-text-title");
    expect(app.layout("id:walkthrough-blocker-own-text-title")?.height ?? 0).toBeGreaterThan(0);
    expect(app.texts()).toContain(t("walkthrough.blocked.contextTooSmall.descriptionUnknownModel", { required: 48, available: 3 }));
  });
});
