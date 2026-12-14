import { expect, test } from "nsh/test";

import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const colorScheme of ["light", "dark"] as const) {
  test(`chat message bubble, ${colorScheme}`, async () => {
    const app = await openUnit("chat-message", { platform: "linux", colorScheme });
    expect(app.layout("id:chat-message-bubble")).not.toBeNull();
    if (!headless(app)) await app.screenshot(`units/chat-message/linux.${colorScheme}.png`);
  });
}
