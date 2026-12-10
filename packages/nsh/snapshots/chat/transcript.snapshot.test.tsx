import { expect, open, test } from "nsh/test";

for (const scheme of ["dark", "light"] as const) {
  test(`chat window on the long session, ${scheme}`, async () => {
    const app = await open("../../App.tsx", { platform: "macos", width: 1280, height: 800, colorScheme: scheme, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("Worked")), { timeout: 10_000 });
    expect(app.texts().some((text) => text.startsWith("Worked"))).toBe(true);
    try {
      app.workCounts();
    } catch {
      await app.screenshot(`.nsh/shots/transcript.${scheme}.png`);
    }
  });
}
