import { expect, open, test } from "nsh/test";

for (const wide of [false, true]) {
  test(`a gap of a branch comparison opens and stays open while the panel reads, ${wide ? "wide" : "narrow"}`, async () => {
    const app = await open("./review-scope-gap-app.tsx", { platform: "macos", width: wide ? 1100 : 700, height: 2000, host: { params: { wide } } });
    if (!wide) await app.press("id:review-src/gap.txt-header");
    await app.waitFor("label:5 unmodified lines");
    await app.press("label:5 unmodified lines");
    await app.waitFor("text:reads 1");
    await app.host.send("status", null);
    await app.host.send("settle", null);
    await app.waitFor("text:row1");
    expect(app.shows("text:row5")).toBe(true);
    await app.host.send("status", null);
    await app.waitFor("text:row1");
    await app.press("text:44 unmodified lines");
    await app.waitFor("text:row32");
    expect(app.shows("text:row5")).toBe(true);
    expect(app.shows("text:reads 1")).toBe(true);
  });
}
