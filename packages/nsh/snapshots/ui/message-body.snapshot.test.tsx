import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`message-body fixture, ${scheme}`, async () => {
    const app = await openUnit("message-body", { platform: "linux", colorScheme: scheme });
    await app.waitFor("id:message-body-user");
    expect(app.layout("id:message-body-user")).not.toBeNull();
    if (!headless(app)) await app.screenshot(`units/message-body/linux.${scheme}.png`);
  });
}
