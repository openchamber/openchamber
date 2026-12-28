import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const EARLY = "id:desktop-first-keys";
const FIELD = "id:composer-input";
const PASSWORD = "id:gate-password";
const EDGES = ["id:edge", "id:tab-stop-edge", "id:column-edge"];

const press = async (app: App, keys: string[]) => {
  for (const key of keys) await app.keyboard.press(key);
};

const clickPlain = async (app: App, place: string) => {
  await app.drag(place, { x: 0, y: 0 });
  await app.clock.runFor(60);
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

  for (const place of ["id:plain", ...(platform === "macos" ? ["id:scroll-bar"] : []), "id:chat-text", "text:Connecting to OpenChamber…", ...EDGES]) {
    test(`a click on ${place} before the message field exists keeps the letters around it on ${platform}`, async () => {
      const app = await start();
      await press(app, ["a", "b"]);
      await clickPlain(app, place);
      await press(app, ["c"]);
      await clickPlain(app, place);
      await press(app, ["d"]);
      await app.clock.runFor(1_000);
      await press(app, ["e"]);
      await app.host.send("shell");
      await app.host.send("composer");
      await app.waitUntil(() => app.value(FIELD) === "abcde");
      await press(app, ["f"]);
      await app.waitUntil(() => app.value(FIELD) === "abcdef");
    });
  }

  for (const edge of EDGES) {
    test(`a drag of ${edge} before the message field exists keeps the letters around it on ${platform}`, async () => {
      const app = await start();
      await press(app, ["a", "b"]);
      await app.dragAndHold(edge, { x: 20, y: 0 });
      await app.clock.runFor(400);
      await app.drop();
      await app.clock.runFor(60);
      await press(app, ["c"]);
      await app.host.send("shell");
      await app.host.send("composer");
      await app.waitUntil(() => app.value(FIELD) === "abc");
    });
  }

  for (const edge of EDGES) {
    for (const gap of [0, 1, 20]) {
      test(`a letter ${gap} ms after a drag of ${edge} that the message field came in follows the early ones on ${platform}`, async () => {
        const app = await start();
        await app.host.send("shell");
        await app.waitFor("text:Shell");
        await press(app, ["a", "b"]);
        await app.dragAndHold(edge, { x: 30, y: 0 });
        await app.clock.runFor(40);
        await app.host.send("composer");
        await app.clock.runFor(60);
        expect(app.value(FIELD)).toBe("ab");
        await app.drop();
        await app.clock.runFor(gap);
        await press(app, ["c"]);
        await app.waitUntil(() => app.value(FIELD) === "abc");
      });
    }
  }

  test(`letters typed only after a click on plain space reach the message field on ${platform}`, async () => {
    const app = await start();
    await clickPlain(app, "id:plain");
    await press(app, ["a", "b"]);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  const endsEarlyText = async (app: App) => {
    await app.clock.runFor(300);
    await app.waitFor(EARLY, { state: "gone" });
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(300);
    expect(app.value(FIELD)).toBe("");
  };

  test(`a pressed button ends the early text on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.press("id:button");
    await app.waitFor("text:presses:1");
    await endsEarlyText(app);
    await press(app, ["c"]);
    await app.waitUntil(() => app.value(FIELD) === "c");
  });

  test(`a field that took the focus after a click keeps the keyboard and ends the early text on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await clickPlain(app, "id:plain");
    await app.host.send("other");
    await press(app, ["b"]);
    await endsEarlyText(app);
    expect(app.value("id:other")).toBe("b");
  });

  test(`a clicked view that takes keys of its own ends the early text on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await clickPlain(app, "id:resize-handle");
    await endsEarlyText(app);
  });

  test(`a held click on chat text keeps the keyboard there until the button is up on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.dragAndHold("id:chat-text", { x: 0, y: 0 });
    await app.clock.runFor(1_000);
    await app.waitFor("text:chat focused:true");
    await app.drop();
    await app.clock.runFor(60);
    await app.waitFor("text:chat focused:false");
    await press(app, ["b"]);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  test(`a message field that comes during a click on chat text gets the letters once the button is up on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.dragAndHold("id:chat-text", { x: 0, y: 0 });
    await app.clock.runFor(300);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitFor(FIELD);
    await app.clock.runFor(100);
    expect(app.value(FIELD)).toBe("");
    await app.drop();
    await app.clock.runFor(60);
    await app.waitUntil(() => app.value(FIELD) === "a");
  });

  if (platform === "macos") {
    for (const place of ["id:desktop-startup", "id:plain"]) {
      test(`letters typed while the app has not yet answered a click on ${place} are kept on macOS`, async () => {
        const app = await start();
        await press(app, ["z", "q"]);
        await app.drag(place, { x: 0, y: 0 });
        await press(app, ["n", "e", "w"]);
        await app.clock.runFor(400);
        await press(app, ["e", "r"]);
        await app.host.send("shell");
        await app.host.send("composer");
        await app.waitUntil(() => app.value(FIELD) === "zqnewer");
      });

      test(`letters typed with the button held on ${place} are kept on macOS`, async () => {
        const app = await start();
        await press(app, ["z", "q"]);
        await app.dragAndHold(place, { x: 0, y: 0 });
        await press(app, ["n"]);
        await app.clock.runFor(400);
        await press(app, ["e"]);
        await app.drop();
        await press(app, ["w"]);
        await app.host.send("shell");
        await app.host.send("composer");
        await app.clock.runFor(60);
        await app.waitUntil(() => app.value(FIELD) === "zqnew");
      });
    }
  }

  test(`a click that selected chat text leaves the keyboard there and keeps the letters on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a", "b"]);
    await app.host.send("select");
    await clickPlain(app, "id:chat-text");
    await app.clock.runFor(1_000);
    await app.waitFor("text:chat focused:true");
    await app.waitFor(EARLY);
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  test(`a click on the text of a chat without a message field ends the early text on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await clickPlain(app, "id:read-only-chat-text");
    await endsEarlyText(app);
  });

  test(`a press released outside the window gives the keyboard back on the next move on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await app.drag("id:plain", { x: 3_000, y: 0 });
    await app.clock.runFor(400);
    await app.hover("id:plain");
    await app.clock.runFor(60);
    await press(app, ["b"]);
    if (platform === "windows") {
      await app.drag("id:page", { x: 5, y: 0 });
      await endsEarlyText(app);
      return;
    }
    await app.host.send("shell");
    await app.host.send("composer");
    await app.waitUntil(() => app.value(FIELD) === "ab");
  });

  if (platform === "windows") {
    for (const x of [0, 5]) {
      test(`a click in a web page that moves the mouse by ${x} ends the early text on Windows`, async () => {
        const app = await start();
        await press(app, ["a"]);
        await app.drag("id:page", { x, y: 0 });
        await endsEarlyText(app);
      });
    }
  }

  test(`the unseen field still goes in time after a click on plain space on ${platform}`, async () => {
    const app = await start();
    await press(app, ["a"]);
    await clickPlain(app, "id:plain");
    await app.waitFor(EARLY);
    await app.clock.runFor(15_100);
    await app.waitFor(EARLY, { state: "gone" });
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

  const atGate = async (before: string[], click?: "plain" | "button") => {
    const app = await start({ gate: "1" });
    await press(app, before);
    await app.host.send("shell");
    await app.waitFor("text:Connecting to OpenChamber…", { state: "gone" });
    if (click === "plain") await clickPlain(app, "id:plain");
    if (click === "button") await app.press("id:button");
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

  for (const click of ["plain", "button"] as const) {
    test(`the password field keeps the keyboard after a ${click} click made before it on ${platform}`, async () => {
      const app = await atGate(["m"], click);
      await press(app, ["s", "e", "c"]);
      expect(app.value(PASSWORD)).toBe("sec");
      await signedIn(app);
    });
  }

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
