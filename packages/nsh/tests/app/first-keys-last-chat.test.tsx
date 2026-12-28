import { expect, open, test } from "nsh/test";

const FIELD = "id:composer-input";

for (const platform of ["macos", "windows"] as const) {
  const start = async (last: string, saved = "", early = ["a", "b"]) => {
    const app = await open("./first-keys-last-chat-app.tsx", { platform, width: 1000, height: 700, clock: {}, host: { params: { last, saved } } });
    await app.waitFor("text:Connecting to OpenChamber…");
    for (const key of early) await app.keyboard.press(key);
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

  for (const { early, text } of [
    { early: [], text: "Kept words" },
    { early: ["a", "b"], text: "Kept wordsab" },
  ]) {
    test(`a draft restored in the last chat has the caret at its end with ${early.length} letters typed early on ${platform}`, async () => {
      const app = await start("1", "Kept words", early);
      await app.clock.runFor(1_500);
      await app.host.send("chat");
      await app.waitFor("text:Chat ses_first");
      await app.waitFor(FIELD);
      await app.clock.runFor(300);
      expect(app.value(FIELD)).toBe(text);
      const at = app.texts().find((shown) => shown.startsWith("selected"));
      expect([`selected ${text.length}-${text.length}`, "selected 2147483647-2147483647"]).toContain(at);
    });
  }
}
