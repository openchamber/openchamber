import { expect, test } from "nsh/test";

import { COMMIT_ACTIONS_UNIT } from "../../src/ui/use-commit-actions.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`use-commit-actions fixture (${scheme})`, async () => {
    const app = await openUnit(COMMIT_ACTIONS_UNIT, { colorScheme: scheme });
    expect(app.shows("id:use-commit-actions-branch-empty-branch")).toBe(true);
    if (!headless(app)) await app.screenshot(`units/use-commit-actions/macos.${scheme}.png`);
  });
}
