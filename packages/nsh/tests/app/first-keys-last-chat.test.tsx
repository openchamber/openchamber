import { expect, open, test } from "nsh/test";

const FIELD = "id:composer-input";

for (const platform of ["macos", "windows"] as const) {
  const start = async (last: string) => {
    const app = await open("./first-keys-last-chat-app.tsx", { platform, width: 1000, height: 700, clock: {}, host: { params: { last } } });
    await app.waitFor("text:Connecting to OpenChamber…");
    await app.keyboard.press("a");
    await app.keyboard.press("b");
    await app.host.send("shell");
    await app.waitFor("text:Draft");
    await app.waitFor(FIELD);
    return app;
  };

  test(`early letters follow the last chat that replaces an automatic draft on ${platform}`, async () => {
    const app = await start("1");
    await app.clock.runFor(100);
    await app.keyboard.press("c");
    await app.clock.runFor(1_500);
    await app.host.send("chat");
    await app.waitFor("text:Chat ses_first");
    await app.waitFor(FIELD);
    await app.waitUntil(() => app.value(FIELD) === "abc");
  });

  test(`early letters go to the draft once the last chat turns out to be gone on ${platform}`, async () => {
    const app = await start("1");
    await app.clock.runFor(100);
    await app.host.send("gone");
    await app.clock.runFor(1_000);
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  test(`early letters go to the draft at once when no last chat is kept on ${platform}`, async () => {
    const app = await start("0");
    await app.clock.runFor(100);
    expect(app.value(FIELD)).toBe("ab");
  });
}
