import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const EARLY = "id:desktop-first-keys";
const FIELD = "id:composer-input";
const PASSWORD = "id:gate-password";

const press = async (app: App, keys: string[]) => {
  for (const key of keys) await app.keyboard.press(key);
};

for (const platform of ["macos", "windows"] as const) {
  const start = async (params: Record<string, string> = {}) => {
    const app = await open("./first-keys-app.tsx", { platform, width: 1000, height: 700, clock: {}, host: { params } });
    await app.waitFor("text:Connecting to OpenChamber…");
    return app;
  };

  test(`letters typed from the first frame reach the message field in order on ${platform}`, async () => {
    const app = await start();
    await press(app, ["s", "e", "n", "x", "Backspace", "d"]);
    await app.host.send("shell");
    await app.waitFor("text:Shell");
    await press(app, ["m", "e"]);
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "sendme");
    await press(app, ["n", "o", "w"]);
    await app.waitUntil(() => app.value(FIELD) === "sendmenow");
  });

  test(`letters of another alphabet and spaces stay as typed on ${platform}`, async () => {
    const app = await start();
    await app.type(EARLY, "привіт, це я");
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "привіт, це я");
  });

  test(`early letters follow the text the chat kept on ${platform}`, async () => {
    const app = await start({ saved: "kept " });
    await press(app, ["a", "b"]);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "kept ab");
  });

  test(`a field that took the keyboard meanwhile keeps it and ends the early text on ${platform}`, async () => {
    const app = await start({ search: "1" });
    await press(app, ["a"]);
    await app.host.send("shell");
    await app.waitFor("id:search");
    await press(app, ["b"]);
    expect(app.value("id:search")).toBe("b");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(100);
    expect(app.value(FIELD)).toBe("");
    expect(app.value("id:search")).toBe("b");
  });

  test(`Enter typed early is a line break and sends nothing on ${platform}`, async () => {
    const app = await start();
    await press(app, ["h", "i", "Enter", "a"]);
    await app.host.send("shell");
    await app.waitFor("text:Shell");
    await press(app, ["b", "Enter"]);
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "hi\nab\n");
  });

  test(`shortcuts work before the message field exists and type nothing on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a", "mod+p"]);
    await app.host.send("shell");
    await app.waitFor("text:palette:false timeline:false");
    await press(app, ["mod+p"]);
    await app.waitFor("text:palette:true timeline:false");
    await press(app, ["mod+p"]);
    await app.waitFor("text:palette:false timeline:false");
    await press(app, ["mod+k", "t"]);
    await app.waitFor("text:palette:false timeline:true");
    await press(app, ["b"]);
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  test(`a click before the message field exists ends the early text on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.press("id:window", { position: { x: 20, y: 600 } });
    await app.waitFor(EARLY, { state: "gone" });
    await press(app, ["b"]);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(100);
    expect(app.value(FIELD)).toBe("");
    await press(app, ["c"]);
    await app.waitUntil(() => app.value(FIELD) === "c");
  });

  test(`early letters wait for a message field whose chat opens later on ${platform}`, async () => {
    const app = await start({ late: "1" });
    await press(app, ["a", "b"]);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(50);
    await app.host.send("session");
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  const atGate = async (before: string[], click = false) => {
    const app = await start({ gate: "1" });
    await press(app, before);
    await app.host.send("shell");
    await app.waitFor("text:Connecting to OpenChamber…", { state: "gone" });
    if (click) await app.press("id:window", { position: { x: 900, y: 600 } });
    await app.host.send("lock");
    await app.waitFor(PASSWORD);
    await app.clock.runFor(100);
    return app;
  };
  const signedIn = async (app: Awaited<ReturnType<typeof start>>) => {
    await press(app, ["Enter"]);
    await app.waitFor("text:Shell");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(100);
    expect(app.value(FIELD)).toBe("");
    await press(app, ["x"]);
    await app.waitUntil(() => app.value(FIELD) === "x");
  };

  test(`the password field keeps the keyboard after a click made before it on ${platform}`, async () => {
    const app = await atGate([], true);
    await press(app, ["s", "e", "c"]);
    expect(app.value(PASSWORD)).toBe("sec");
    await signedIn(app);
  });

  test(`a locked sign-in screen without a field ends the early text on ${platform}`, async () => {
    const app = await start({ gate: "1", tunnel: "1" });
    await press(app, ["s", "e"]);
    await app.host.send("shell");
    await app.waitFor(EARLY);
    await app.host.send("lock");
    await app.waitFor("id:gate");
    await app.waitFor(EARLY, { state: "gone" });
  });

  test(`a sign-in screen that cannot check ends the early text on ${platform}`, async () => {
    const app = await start({ gate: "1", unchecked: "1" });
    await press(app, ["s", "e"]);
    await app.waitFor(EARLY);
    await app.host.send("shell");
    await app.waitFor("id:gate");
    await app.waitFor(EARLY, { state: "gone" });
  });

  test(`password letters typed before its field never reach the message on ${platform}`, async () => {
    const app = await atGate(["s", "e"]);
    await press(app, ["c"]);
    expect(app.value(PASSWORD)).toBe("c");
    await signedIn(app);
  });

  test(`a clicked terminal keeps the keyboard and ends the early text on ${platform}`, async () => {
    const app = await start({ terminal: "1" });
    await press(app, ["a"]);
    await app.host.send("shell");
    await app.waitFor("id:terminal-screen");
    await app.press("id:terminal-screen");
    await app.clock.runFor(100);
    await press(app, ["l", "s"]);
    await app.waitFor("text:shell:ls");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(100);
    expect(app.value(FIELD)).toBe("");
  });

  test(`Backspace right after the handover takes back the letter handed over on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a", "b"]);
    await app.host.send("sink");
    await app.waitFor("text:sink:ab");
    await press(app, ["Backspace"]);
    await app.waitFor("text:sink:a");
    await press(app, ["c"]);
    await app.waitFor("text:sink:ac");
  });

  test(`the unseen field goes a second after the handover on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.host.send("sink");
    await app.waitFor("text:sink:a");
    await app.waitFor(EARLY);
    await app.clock.runFor(1_100);
    await app.waitFor(EARLY, { state: "gone" });
  });

  test(`the unseen field goes when no message field comes on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.clock.runFor(15_100);
    await app.waitFor(EARLY, { state: "gone" });
  });
}
