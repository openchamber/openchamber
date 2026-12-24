import { expect, test } from "nsh/test";

import { mcpOAuthSignInIDs as ids } from "../../src/ui/mcp-o-auth-sign-in.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const scheme of ["light", "dark"] as const) {
  test(`mcp-o-auth-sign-in fixture, ${scheme}`, async () => {
    const app = await openUnit("mcp-o-auth-sign-in", { colorScheme: scheme });
    await app.waitFor(`id:${ids.part(ids.state("auto-start"), "personal", "field-workspace-input")}`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture) return;
    await app.setViewport(Math.ceil(fixture.width), Math.ceil(fixture.height));
    expect(app.layout("id:fixture")?.clipped).toBe(false);
    if (!headless(app)) await app.screenshot(`units/mcp-o-auth-sign-in/macos.${scheme}.png`);
  });
}
