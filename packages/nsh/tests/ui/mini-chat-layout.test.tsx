import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { miniChatDirectory, miniChatProject, miniChatSessionID, miniChatTitle } from "../../src/ui/mini-chat-layout.states";
import reactDark from "../../units/mini-chat-layout/react.dark.layout.json";
import reactLight from "../../units/mini-chat-layout/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("mini-chat-layout", {}, { only });
const pin = "id:mini-chat-layout-pin";
const main = "id:mini-chat-layout-main";
const header = "id:mini-chat-layout-header";

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the unavailable frame matches React in ${colorScheme}`, async () => {
    const app = await openUnit("mini-chat-layout", { colorScheme });
    const node = reference.nodes.find((item: { testID: string | null }) => item.testID === "mini-chat-layout");
    expect(!!node).toBe(true);
    expectReactBox({ id: node?.testID, height: app.layout("id:mini-chat-layout")?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "mini-chat-layout", fill: app.viewStyle("id:mini-chat-layout")?.backgroundColor ?? null }, {
      id: "mini-chat-layout", fill: node?.background ?? null,
    });
    const label = t("miniChat.unavailable.title");
    expect(reference.nodes.some((item: { text?: string }) => item.text?.includes(label))).toBe(true);
    expect(app.texts()).toContain(label);
  });
}

test("a named session uses its trimmed title and the switcher opens as a button", async () => {
  const app = await open("session");
  const switcher = "id:mini-chat-layout-switch-session";
  expect(app.texts()).toContain(miniChatTitle.trim());
  expect(app.accessibility(switcher)).toMatchObject({ role: "button", name: t("sessions.switcher.openAria") });
  await app.press(switcher);
  expect(app.count("role:menu")).toBe(1);
  await app.keyboard.press("escape");
  await app.waitFor("role:menu", { state: "gone" });
});

test("the project label is hidden on a chat draft but shown on a project draft", async () => {
  const chat = await open("chat-draft");
  expect(chat.texts()).toContain(t("miniChat.header.newSession"));
  expect(chat.texts()).not.toContain(miniChatProject.label);
  const project = await open("project-draft");
  expect(project.texts()).toContain(t("miniChat.header.newSession"));
  expect(project.texts()).toContain(miniChatProject.label);
});

test("the session meter distinguishes measured and compacted context", async () => {
  const measured = await open("session");
  expect(measured.accessibility("id:mini-chat-layout-usage >> role:progressbar")?.value).toBe("0%");
  const compacted = await open("compacted");
  expect(compacted.shows("id:mini-chat-layout-usage >> text:—")).toBe(true);
});

test("macOS traffic-light spacing and title bar height use the native generation", async () => {
  const old = await open("mac15");
  expect(old.layout(header)?.height).toBe(56);
  const modern = await open("mac26");
  expect(modern.layout(header)?.height).toBe(44);
  expect(modern.layout("id:mini-chat-layout-switch-session")?.x).toBe(88 + (modern.layout(header)?.x ?? 0));
});

test("an authoritative pin state is reversible and a rejected write restores the label", async () => {
  const app = await open("unpinned");
  expect(app.accessibility(pin)).toMatchObject({ role: "button", name: t("miniChat.actions.pinAria") });
  await app.press(pin);
  expect(probeCount(app, "mini-chat-layout:pin:true")).toBe(1);
  expect(app.accessibility(pin)?.name).toBe(t("miniChat.actions.unpinAria"));
  const failed = await open("pin-failure");
  await failed.press(pin);
  expect(probeCount(failed, "mini-chat-layout:pin:false")).toBe(1);
  await failed.waitUntil(() => failed.accessibility(pin)?.name === t("miniChat.actions.unpinAria"));
});

test("opening the main window supplies the right session or draft and closes only on focus", async () => {
  for (const [state, payload] of [
    ["session", { sessionId: miniChatSessionID, directory: miniChatDirectory }],
    ["project-draft", { mode: "draft", directory: miniChatDirectory, projectId: miniChatProject.id }],
    ["chat-draft", { mode: "draft", directory: "", projectId: null }],
    ["focus-failure", { mode: "draft", directory: miniChatDirectory, projectId: null }],
  ] as const) {
    const app = await open(state);
    expect(app.accessibility(main)).toMatchObject({ role: "button", name: t("miniChat.actions.openMainAria") });
    await app.press(main);
    expect(probeCount(app, `mini-chat-layout:focus:${JSON.stringify(payload)}`)).toBe(1);
    expect(probeCount(app, "mini-chat-layout:close")).toBe(state === "focus-failure" ? 0 : 1);
  }
});
