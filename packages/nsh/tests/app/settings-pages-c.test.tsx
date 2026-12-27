import { describe, expect, open, test } from "nsh/test";

const openApp = (scenario: string) => open("./settings-pages-c-app.tsx", { platform: "macos", width: 1280, height: 900, host: { params: { scenario } } });

describe("settings pages on real stores: plugins, settings target, snippet replacement", () => {
  test("opening Plugins with no catalog loaded settles: the app goes quiet and takes a press instead of the draft hydration looping", async () => {
    const app = await openApp("plugins");
    await app.press("id:ping");
    await app.press("id:ping");
    expect(app.accessibility("id:pings")?.name).toBe("2");
  });

  test("Plugins and the skills catalog follow the project chosen in Settings, not the project active in chat", async () => {
    const app = await openApp("target");
    await app.waitUntil(() => app.accessibility("id:plugins-directory")?.name === "/work/b");
    expect(app.accessibility("id:library-directory")?.name).toBe("/work/b");
  });

  test("choosing another library project with an unsaved snippet edit asks first and switches only after Discard", async () => {
    const app = await openApp("confirm");
    await app.waitUntil(() => app.accessibility("id:library-target")?.name === "/work/b");
    await app.press("id:choose-a");
    await app.waitUntil(() => app.shows("text:Discard unsaved changes?"));
    expect(app.accessibility("id:library-target")?.name).toBe("/work/b");
    await app.press("id:settings-target-library-confirm-action");
    await app.waitUntil(() => app.accessibility("id:library-target")?.name === "/work/a");
  });

  test("declining the discard question keeps the chosen project", async () => {
    const app = await openApp("confirm");
    await app.press("id:choose-a");
    await app.waitUntil(() => app.shows("text:Discard unsaved changes?"));
    await app.press("id:settings-target-library-confirm-decline");
    await app.waitUntil(() => !app.shows("text:Discard unsaved changes?"));
    expect(app.accessibility("id:library-target")?.name).toBe("/work/b");
  });

  for (const [kind, first, second, field] of [
    ["plugin file", "one.ts", "two.ts", "id:plugins-page-content-field"],
    ["plugin's options", "left.js", "right.js", "id:plugins-page-options-field"],
  ] as const) {
    test(`a ${kind} edited during a slow save is written to its own item after another one opens`, async () => {
      const app = await openApp("saves");
      const writes = (): string[] => JSON.parse(app.storage()["plugin-writes"] ?? "[]");
      const text = (word: string) => kind === "plugin file" ? word : `{"${word}":1}`;
      await app.waitFor(`text:${first}`);
      await app.press(`text:${first}`);
      await app.waitFor(field);
      for (const word of ["early", "late"]) {
        await app.clear(field);
        await app.type(field, text(word));
        await app.keyboard.press("tab");
      }
      await app.waitUntil(() => writes().length === 1);
      await app.press("id:plugins-page-back");
      await app.press(`text:${second}`);
      await app.waitFor(field);
      const other = app.value(field);
      await app.press("id:finish-first");
      await app.waitUntil(() => writes().length === 2);
      const id = kind === "plugin file" ? "file-one" : "entry-left";
      expect(writes()).toEqual([`${id} ${text("early")}`, `${id} ${text("late")}`]);
      expect(app.value(field)).toBe(other);
    });
  }

  test("the settings search command opens the Add plugin dialog", async () => {
    const app = await openApp("saves");
    await app.waitFor("text:one.ts");
    expect(app.shows("text:From local path")).toBe(false);
    await app.press("id:ask-to-add");
    await app.waitFor("text:From local path");
  });
});
