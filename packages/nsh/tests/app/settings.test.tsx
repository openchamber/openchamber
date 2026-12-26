import { expect, open, test } from "nsh/test";

const app = (platform: "macos" | "linux" | "web" = "macos") => open("./settings-app.tsx", { platform, width: 1280, height: 800 });
const shortcuts = "id:shortcuts-page-shortcuts";

// The test host delivers onKeyDown to a focused view only when it plays Linux; the recorders listen with it.
async function openShortcuts() {
  const settings = await app("linux");
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  await settings.press("id:settings-view-nav-shortcuts");
  await settings.waitFor(`${shortcuts}-find-by-key`);
  return settings;
}

test("the window follows useUIStore and shows the stored page through the registry", async () => {
  const settings = await app();
  await settings.waitFor("text:false:about:none:0");
  expect(settings.shows("id:settings-dialog")).toBe(false);

  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  expect(settings.shows("id:settings-dialog")).toBe(true);
  expect(settings.texts()).toContain("true:about:none:0");
});

test("opening puts the keyboard in the settings search, as React's initial focus does", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  for (const key of ["z", "z", "z", "q", "q", "q"]) await settings.keyboard.press(key);
  await settings.waitFor("text:No matching settings");
});

test("the navigation lists React's pages and the search finds a setting by its words", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  expect(settings.shows("id:settings-view-nav-general")).toBe(true);
  expect(settings.shows("id:settings-view-nav-appearance")).toBe(true);
  for (const key of ["l", "a", "n", "g", "u", "a", "g", "e"]) await settings.keyboard.press(key);
  await settings.waitFor("id:settings-view-result-appearance.language");
});

for (const [name, keys] of [["Escape", "escape"], ["the Settings shortcut", "mod+,"]] as const) {
  test(`closing with ${name} keeps the text of the field being typed in, once`, async () => {
    const settings = await app();
    await settings.press("id:open");
    await settings.press("id:settings-view-nav-behavior");
    await settings.type("label:Note", "typed");
    await settings.keyboard.press(keys);
    await settings.waitUntil(() => !settings.shows("id:settings-dialog"));
    expect(settings.texts()).toContain("Kept notes: typed");
  });
}

test("closing with Escape keeps a number that waits for its field to be left", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.press("id:settings-view-nav-behavior");
  await settings.type("label:Hours", "2");
  expect(settings.texts()).toContain("Kept hours: 4");
  await settings.keyboard.press("escape");
  await settings.waitUntil(() => !settings.shows("id:settings-dialog"));
  expect(settings.texts()).toContain("Kept hours: 42");
});

test("in a browser the search finds the settings that only the web app has", async () => {
  const settings = await app("web");
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  for (const key of "pwa") await settings.keyboard.press(key);
  await settings.waitFor("id:settings-view-result-appearance.pwa-install-name");
  expect(settings.shows("id:settings-view-result-appearance.pwa-orientation")).toBe(true);
});

test("a page built on SettingsPageLayout fills the pane beside the navigation and shows its content", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  await settings.press("id:settings-view-nav-general");
  await settings.waitFor("text:registered general page");
  const pane = settings.layout("id:general-layout");
  const body = settings.layout("id:general-body");
  expect((pane?.height ?? 0) > 400).toBe(true);
  expect((body?.height ?? 0) > 0).toBe(true);
});

test("a page's first section starts at the page's padding and the next one keeps its gap", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  await settings.press("id:settings-view-nav-general");
  await settings.waitFor("text:registered general page");
  const top = (id: string) => settings.layout(`id:${id}`)?.y ?? Number.NaN;
  expect(top("general-first-header")).toBe(top("general-first"));
  expect(top("general-first") - top("general-layout-content")).toBe(32);
  expect(top("general-second-header") - top("general-second")).toBe(40);
});

test("on a wide Appearance page the themes lie in two columns and Browse themes has its label", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  await settings.press("id:settings-view-nav-appearance");
  await settings.waitFor("id:picker-list-listbox");
  const [first, second, third] = ["aura-light", "aurora-light", "ayu-light"].map((id) => settings.layout(`id:picker-list-option-${id}`));
  expect(second?.y).toBe(first?.y);
  expect((second?.x ?? 0) > (first?.x ?? 0)).toBe(true);
  expect(third?.y).toBe((first?.y ?? 0) + 32);
  expect(settings.shows("id:picker-import-button >> text:Browse themes")).toBe(true);
});

test("the close button tells the store and the owner once", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  await settings.press("id:settings-view-close");
  await settings.waitFor("text:false:about:none:1");
  expect(settings.shows("id:settings-dialog")).toBe(false);
});

test("Escape closes Settings after clicking Appearance", async () => {
  const settings = await app();
  await settings.press("id:open");
  await settings.waitFor("text:registered about page");
  await settings.press("id:settings-view-nav-appearance");
  await settings.waitFor("text:Color mode");
  await settings.keyboard.press("escape");
  await settings.waitFor("text:false:appearance:none:1");
  expect(settings.shows("id:settings-dialog")).toBe(false);
});

test("Find by key takes Mod+N and clears its filter on Escape without closing Settings", async () => {
  const settings = await openShortcuts();
  const findByKey = `${shortcuts}-find-by-key`;
  await settings.press(findByKey);
  await settings.keyboard.press("mod+n");
  await settings.waitFor(`${shortcuts}-key-filter`);
  expect(settings.shows(`${shortcuts}-row-new_chat`)).toBe(true);
  expect(settings.shows(`${shortcuts}-row-focus_input`)).toBe(false);

  await settings.keyboard.press("escape");
  await settings.waitFor(`${shortcuts}-key-filter`, { state: "gone" });
  expect(settings.shows(`${shortcuts}-recording`)).toBe(true);
  expect(settings.shows("id:settings-dialog")).toBe(true);
  await settings.press(findByKey);
  await settings.keyboard.press("escape");
  await settings.waitFor("text:false:shortcuts:none:1");
  expect(settings.texts()).toContain("New chat shortcuts: 0");
});

test("Edit captures Mod+N and restores the app shortcut after the recorder closes", async () => {
  const settings = await openShortcuts();
  const recorder = `${shortcuts}-edit-dialog`;
  await settings.press(`${shortcuts}-edit-new_chat`);
  await settings.waitFor(`${recorder}-recorder`);
  await settings.keyboard.press("mod+n");
  await settings.waitFor(`${recorder}-chord-1`);

  await settings.keyboard.press("escape");
  expect(settings.shows(recorder)).toBe(true);
  await settings.press(`${recorder}-cancel`);
  await settings.waitFor(recorder, { state: "gone" });
  await settings.keyboard.press("escape");
  await settings.waitFor("text:false:shortcuts:none:1");
  expect(settings.texts()).toContain("New chat shortcuts: 0");

  await settings.keyboard.press("mod+n");
  await settings.waitFor("text:New chat shortcuts: 1");
});

test("a jump request opens its page, selects it in the store and is consumed", async () => {
  const settings = await app();
  await settings.press("id:jump");
  await settings.waitFor("text:registered git page");
  await settings.waitFor("text:true:git:none:0");

  await settings.keyboard.press("escape");
  await settings.waitFor("text:false:git:none:1");
});
