import { expectReactBox, withoutSheen } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { draftText } from "../../src/ui/render-composer-form.states";
import reactDark from "../../units/render-composer-form/react.dark.layout.json";
import reactLight from "../../units/render-composer-form/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "render-composer-form";
const open = (state: string) => openUnit(unit, {}, { state });
const input = "id:chat-input";
const send = "label:Send message";

async function typeIntoOpenComposer(app: App) {
  // On macOS, app.type clicks an unfocused input, which would dismiss the popup.
  await app.host.send("composer-form:focus-editor");
  await app.type(input, "x");
  expect(app.value(input)).toBe("x");
  expect(app.enabled(send)).toBe(true);
}

for (const [colorScheme, reference] of [["light", reactLight], ["dark", withoutSheen(reactDark, "#191615ff", "#161312ff")]] as const) {
  test(`the composer surface matches React's actual dimensions and fill, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === "composer-form-surface");
    expect(node).toBeDefined();
    const actual = app.layout("id:composer-form-surface");
    expect(actual).not.toBeNull();
    expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node?.bounds.height });
    expect(actual?.width).toBe(node?.bounds.width);
    expectReactBox({ id: "composer-form-surface", fill: app.viewStyle("id:composer-form-surface")?.backgroundColor ?? null }, {
      id: "composer-form-surface", fill: node?.background,
    });
  });
}

test("the composer surface takes the wide column inset in a wide window", async () => {
  const app = await openUnit(unit, { width: 1454 }, { wide: "true" });
  await app.waitUntil(() => app.layout("id:composer-form-surface")?.width === 720);
});

test("normal and shell editors retain the supplied draft; no session leaves the editor disabled", async () => {
  const standard = await open("base");
  expect(standard.value("id:chat-input")).toBe(draftText);
  await standard.press("label:Send message");
  expect(probeCount(standard, `send:${draftText}`)).toBe(1);
  const shell = await open("shell");
  expect(shell.value("id:chat-input")).toBe("git status");
  const noSession = await open("no-session");
  await expect(noSession.type("id:chat-input", "x")).rejects.toThrow("is not editable");
  expect(noSession.value("id:chat-input")).toBe("");
});

test("the mobile pill expands to the editor without losing its text", async () => {
  const app = await open("mobile-pill");
  expect(app.count("id:chat-input")).toBe(0);
  expect(app.accessibility("id:composer-form-pill-prompt")?.role).toBe("button");
  await app.press("id:composer-form-pill-prompt");
  expect(probeCount(app, "expand")).toBe(1);
  expect(app.count("id:composer-form-pill")).toBe(0);
  expect(app.value("id:chat-input")).toBe(draftText);
  const pending = await open("mobile-pending");
  expect(pending.count("id:composer-form-pill-send")).toBe(0);
});

test("the draft targets can disable Send and selection replaces the editor", async () => {
  const offline = await open("unavailable-draft");
  expect(offline.enabled("label:Send message")).toBe(false);
  const selection = await open("selection");
  expect(selection.count("id:composer-form-selection")).toBe(1);
  expect(selection.count("id:chat-input")).toBe(0);
});

test("file drop and mention drop have distinct hints and the attach action stays named", async () => {
  const app = await open("drop-files");
  const attach = app.accessibility("id:composer-form-attach-drop");
  expect({ role: attach?.role, label: attach?.label }).toEqual({ role: "button", label: "Attach files" });
  expect(app.texts()).toContain("Drop files here to attach");
  await app.press("id:composer-form-attach-drop");
  expect(probeCount(app, "attach-files")).toBe(1);
  const mention = await open("drop-mention");
  expect(mention.texts()).toContain("Drop to insert as mention");
});

test("the attachment menu still picks files after typing into the composer", async () => {
  const app = await open("empty");
  const files = "role:menuitem[Attach files]";
  await app.press("role:button[Add attachment]");
  await app.waitFor(files);
  await typeIntoOpenComposer(app);
  await app.press(files);
  await app.waitUntil(() => probeCount(app, "attach-files") === 1);
});

test("typing into the composer keeps the model picker open with its search intact", async () => {
  const app = await openUnit(unit, {}, { state: "empty", modelPicker: "true" });
  const search = "id:composer-model-model-picker-search";
  await app.press("id:composer-model-model-trigger");
  await app.waitFor(search);
  await app.type(search, "auto");
  expect(app.value(search)).toBe("auto");

  await typeIntoOpenComposer(app);
  expect(app.shows(search)).toBe(true);
  expect(app.value(search)).toBe("auto");
});

test("a paste choice forwards the selected action with explicit confirmation", async () => {
  const app = await open("paste-text");
  await app.press("text:Paste inline");
  expect(probeCount(app, "paste:inline:true")).toBe(1);
  expect(app.count("id:composer-form-paste-choice")).toBe(0);
});
