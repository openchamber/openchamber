import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const FIELD = "id:composer-input";
type Platform = "macos" | "windows" | "linux";

const start = async (platform: Platform, view = "") => {
  const app = await open("./typed-letters-app.tsx", { platform, width: 1000, height: 700, clock: {}, host: { params: { view } } });
  await app.waitFor(FIELD);
  await app.clock.runFor(200);
  return app;
};

const HELLO = [["п", "g"], ["р", "h"], ["и", "b"], ["в", "d"], ["і", "s"], ["т", "n"]] as const;
const typeKeys = async (app: App, keys: readonly (readonly [string, string])[]) => {
  for (const [text, key] of keys) await app.keyboard.typeKey(text, key);
};

for (const platform of ["macos", "windows"] as const) {
  test(`a word typed outside the field keeps every letter of its layout on ${platform}`, async () => {
    const app = await start(platform);
    await app.press("id:blank");
    await typeKeys(app, HELLO);
    await app.waitUntil(() => app.value(FIELD) === "привіт");
    expect(app.value(FIELD)).toBe("привіт");
  });

  test(`a capital and a sign of the layout come as typed on ${platform}`, async () => {
    const app = await start(platform);
    await app.press("id:blank");
    await app.keyboard.typeKey("Ї", "shift+]");
    await app.waitUntil(() => app.value(FIELD) === "Ї");
    await app.press("id:blank");
    await app.keyboard.typeKey("№", "shift+3");
    await app.waitUntil(() => app.value(FIELD) === "Ї№");
    await app.press("id:blank");
    await app.keyboard.press("a");
    await app.waitUntil(() => app.value(FIELD) === "Ї№a");
  });

  test(`a shortcut goes by the place of its key and types nothing on ${platform}`, async () => {
    const app = await start(platform);
    await app.press("id:blank");
    await app.keyboard.typeKey("з", "mod+p");
    await app.waitFor("text:palette:true");
    await app.keyboard.typeKey("п", "g");
    expect(app.value(FIELD)).toBe("");
  });

  test(`a letter typed on a cell edits it with that letter and leaves the message alone on ${platform}`, async () => {
    const app = await start(platform, "table");
    await app.press("id:table-cell-0-0");
    await typeKeys(app, HELLO);
    await app.waitUntil(() => app.value("id:table-editor") === "привіт");
    await app.keyboard.press("enter");
    await app.waitFor("text:cell:привіт,2.00,40");
    expect(app.value(FIELD)).toBe("");
  });

  test(`a clicked terminal gets the letters on ${platform}`, async () => {
    const app = await start(platform, "terminal");
    await app.press("id:terminal-screen");
    await app.clock.runFor(100);
    await typeKeys(app, HELLO);
    await app.waitFor("text:heard:привіт");
    expect(app.value(FIELD)).toBe("");
  });
}

// The test host gives a view its own keys only on Linux.
test("the paste choice gets the letter typed on it", async () => {
  const app = await start("linux", "choice");
  await app.host.send("choice");
  await app.waitFor("id:choice");
  await app.keyboard.typeKey("п", "g");
  await app.waitFor("text:heard:п");
  expect(app.value(FIELD)).toBe("");
});

test("a focused extension surface gets the letters", async () => {
  const app = await start("linux", "surface");
  await app.host.send("guests");
  await app.waitFor("id:surface-pane");
  await app.drag("id:surface-pane", { x: 0, y: 0 });
  await app.keyboard.typeKey("п", "g");
  await app.clock.runFor(300);
  await app.waitFor("text:heard:п");
  expect(app.value(FIELD)).toBe("");
});

test("a key the message field declines goes on to the view that has the keyboard", async () => {
  const app = await start("linux", "keys");
  await app.host.send("hide");
  await app.press("id:keys");
  await app.waitFor("text:keys:true");
  await app.keyboard.typeKey("п", "g");
  await app.waitFor("text:heard:п");
  await app.host.send("show");
  await app.press("id:keys");
  await app.waitFor("text:keys:true");
  await app.keyboard.typeKey("р", "h");
  await app.waitUntil(() => app.value(FIELD) === "р");
  expect(app.shows("text:heard:п")).toBe(true);
});

for (const kind of ["file", "note"]) {
  test(`with a ${kind} focused in the panel's own window, letters in the main window go to the message field`, async () => {
    const app = await start("macos", `panel-${kind}`);
    const main = app.window("main");
    await app.waitUntil(() => app.window("panel").state()?.focused === true);
    if (kind === "note") await app.press("id:note");
    else await app.host.send("focus-file");
    await app.clock.runFor(100);
    await app.host.send("main-window");
    await app.waitUntil(() => main.state()?.focused === true);
    await typeKeys(app, HELLO);
    await app.waitUntil(() => app.value(FIELD) === "\u043f\u0440\u0438\u0432\u0456\u0442");
  });
}

const LISTS = [
  { view: "select", trigger: "id:fruit", stops: 1, kept: "text:picked:apple", chosen: "text:picked:peach" },
  { view: "period", trigger: "id:time-period", stops: 3, kept: "text:time:09:30", chosen: "text:time:21:30" },
] as const;
const focusList = async (app: App, platform: Platform, list: typeof LISTS[number]) => {
  await app.press("id:blank");
  if (platform === "macos") {
    await app.host.send("focus-blank");
    for (let stop = 0; stop < list.stops; stop++) await app.keyboard.press("tab");
  } else {
    await app.press(list.trigger);
    await app.clock.runFor(300);
    await app.keyboard.press("escape");
  }
  await app.clock.runFor(300);
};

for (const platform of ["macos", "windows"] as const) for (const list of LISTS) {
  test(`a closed ${list.view} list that has the keyboard leaves the letter to the message field on ${platform}`, async () => {
    const app = await start(platform, list.view);
    await focusList(app, platform, list);
    await app.keyboard.typeKey("\u043f", "g");
    await app.waitUntil(() => app.value(FIELD) === "\u043f");
    expect(app.shows(list.kept)).toBe(true);
    await app.host.send("hide");
    await focusList(app, platform, list);
    await app.keyboard.typeKey("\u043f", "g");
    await app.waitFor(list.chosen);
  });
}
