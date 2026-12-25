import { expect, open, test } from "nsh/test";

for (const root of ["desktop", "phone"]) {
  test(`${root}: each provider list reloads when the server says it changed`, async () => {
    const app = await open("./provider-lists-app.tsx", { host: { params: { root } } });
    await app.waitFor("text:hosts:github");
    await app.waitFor("text:trackers:linear");
    await app.waitFor("text:usage:none");
    await app.press("id:extend");
    expect(app.texts()).toContain("trackers:linear");
    await app.press("id:trackers-changed");
    await app.waitFor("text:trackers:linear,acme-tickets");
    expect(app.texts()).toContain("hosts:github");
    await app.press("id:hosts-changed");
    await app.waitFor("text:hosts:github,acme");
    expect(app.texts()).toContain("usage:none");
    await app.press("id:usage-changed");
    await app.waitFor("text:usage:ext-acme-usage");
  });
}
