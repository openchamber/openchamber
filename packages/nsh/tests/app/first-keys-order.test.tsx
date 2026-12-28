import { open, test } from "nsh/test";

const EARLY = "id:desktop-first-keys";

for (const platform of ["macos", "windows"] as const) {
  const start = (params: Record<string, string>) => open("./first-keys-order-app.tsx", { platform, width: 600, height: 300, clock: {}, host: { params } });

  test(`letters typed while the message field has not told of the first ones yet keep their order on ${platform}`, async () => {
    const app = await start({ saved: "kept ", late: "1" });
    await app.type(EARLY, "abcdefg");
    await app.host.send("composer");
    await app.waitFor("text:field:kept abcdefg|");
    await app.keyboard.press("h");
    await app.clock.runFor(200);
    await app.waitFor("text:field:kept abcdefgh|");
    await app.keyboard.press("i");
    await app.clock.runFor(200);
    await app.waitFor("text:field:kept abcdefghi|");
  });

  for (const [quiet, told] of [["0", "told"], ["1", "not told yet"]] as const) {
    test(`a letter that reaches the unseen field after the handover goes before the later ones, ${told}, on ${platform}`, async () => {
      const app = await start({ saved: "kept ", quiet });
      await app.type(EARLY, "send m");
      await app.host.send("composer");
      await app.waitFor("text:field:kept send m|");
      await app.host.send("type", " no");
      await app.waitFor("text:field:kept send m no|");
      await app.type(EARLY, "e");
      await app.waitFor("text:field:kept send me no|");
      await app.host.send("type", "w");
      await app.waitFor("text:field:kept send me now|");
    });

    test(`the first letter of all goes before the later ones when it comes after the handover, ${told}, on ${platform}`, async () => {
      const app = await start({ saved: "kept ", quiet });
      await app.waitFor(EARLY);
      await app.host.send("composer");
      await app.host.send("type", "b");
      await app.waitFor("text:field:kept b|");
      await app.type(EARLY, "a");
      await app.waitFor("text:field:kept ab|");
      await app.host.send("type", "c");
      await app.waitFor("text:field:kept abc|");
    });
  }
}
