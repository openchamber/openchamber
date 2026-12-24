import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/settings-view/react.dark.layout.json";
import reactLight from "../../units/settings-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("settings-view", {}, { only });
const input = "id:settings-view-search";
const result = (id: string) => `id:settings-view-result-${id}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the Settings frame matches React in ${colorScheme}`, async () => {
    const app = await openUnit("settings-view", { colorScheme });
    const node = reference.nodes.find((item: { testID: string | null }) => item.testID === "settings-view-frame");
    expect(!!node).toBe(true);
    expectReactBox({ id: node?.testID, height: app.layout("id:settings-view-frame")?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "settings-view-frame", fill: app.viewStyle("id:settings-view-frame")?.backgroundColor ?? null }, {
      id: "settings-view-frame", fill: node?.background ?? null,
    });
    const label = t("settings.page.about.title");
    expect(reference.nodes.some((item: { text?: string }) => item.text === label)).toBe(true);
    expect(app.texts()).toContain(label);
  });
}

for (const runtime of ["web", "desktop"]) {
  test(`voice search keeps the query while availability changes on ${runtime}`, async () => {
    const app = await open(`voice-${runtime}`);
    const tts = result("voice.tts-endpoint-path");
    const stt = result("voice.stt-endpoint-path");
    await app.type(input, "endpoint path");
    expect([app.count(tts), app.count(stt)]).toEqual([1, 1]);
    for (const [state, counts] of [
      ["stt", [0, 1]], ["auto", [1, 1]], ["local", [0, 1]], ["none", [0, 0]], ["dictation", [0, 1]], ["restore", [1, 1]],
    ] as const) {
      await app.press(`id:settings-voice-${state}`);
      expect([app.count(tts), app.count(stt)]).toEqual(counts);
      expect(app.value(input)).toBe("endpoint path");
    }
  });
}

test("search keyboard navigation opens the highlighted target and Escape clears the query", async () => {
  const app = await open("voice-web");
  await app.type(input, "endpoint path");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(probeCount(app, "settings-view:target:voice:voice.stt-endpoint-path")).toBe(1);
  expect(probeCount(app, "settings-view:reveal:voice.stt-endpoint-path")).toBe(1);
  expect(probeCount(app, "settings-view:page:voice")).toBe(1);
  await app.keyboard.press("escape");
  expect(app.count(result("voice.stt-endpoint-path"))).toBe(0);
  expect(app.value(input)).toBe("");
});

test("adding an MCP server from search requests automatic protocol negotiation", async () => {
  const app = await open("mcp");
  await app.type(input, "add server");
  const add = result("mcp.create");
  expect(app.accessibility(add)?.role).toBe("button");
  await app.press(add);
  expect(probeCount(app, "settings-view:mcp-protocol:auto")).toBe(1);
  expect(probeCount(app, "settings-view:page:mcp")).toBe(1);
  expect(probeCount(app, "settings-view:reveal:mcp.server")).toBe(1);
});

test("Back from a split detail first goes to the page sidebar, then to Settings", async () => {
  const app = await open("detail");
  const back = "id:settings-view-back";
  expect(app.accessibility(back)).toMatchObject({ role: "button", name: t("settings.view.actions.back") });
  await app.press(back);
  expect(app.accessibility(back)?.name).toBe(t("settings.view.actions.backToSettings"));
  await app.press(back);
  expect(app.count(back)).toBe(0);
  expect(app.count(input)).toBe(1);
  await app.press("id:settings-view-nav-projects");
  expect(probeCount(app, "settings-view:page:projects")).toBe(1);
  expect(app.accessibility(back)?.name).toBe(t("settings.view.actions.backToSettings"));
});

test("Close settings is an accessible button and calls its action once", async () => {
  const app = await open("mobile");
  const close = "id:settings-view-close";
  expect(app.accessibility(close)).toMatchObject({ role: "button", name: t("settings.view.actions.closeSettings") });
  await app.press(close);
  expect(probeCount(app, "settings-view:close")).toBe(1);
});

test("a page with a badge is announced with it", async () => {
  const app = await open("tunnel");
  expect(app.accessibility("id:settings-view-nav-tunnel")).toMatchObject({ role: "button", name: "External tunnel beta" });
  expect(app.accessibility("id:settings-view-nav-about")?.name).toBe("About");
});

test("Back leaves a voice subpage on a phone before it leaves the page", async () => {
  const app = await open("phone-voice");
  const back = "id:settings-view-back";
  expect(app.texts()).toContain(t("settings.voice.page.section.speechRecognition"));
  expect(app.accessibility(back)?.name).toBe(t("settings.view.actions.back"));
  await app.press(back);
  expect(app.texts()).not.toContain(t("settings.voice.page.section.speechRecognition"));
  expect(app.accessibility(back)?.name).toBe(t("settings.view.actions.backToSettings"));
});

test("a page is built while the pointer rests on its row, and goes when a search or another page takes over", async () => {
  const app = await open("ahead");
  const row = (page: string) => `id:settings-view-nav-${page}`;
  await app.hover(row("chat"));
  await app.waitFor("id:built-chat");
  expect(app.count("id:built-about")).toBe(1);
  expect(probeCount(app, "settings-view:page:chat")).toBe(0);
  await app.type(input, "x");
  await app.wait(50);
  expect(app.count("id:built-chat")).toBe(0);
  await app.press("id:settings-view-clear");
  await app.hover(row("shortcuts"));
  await app.waitFor("id:built-shortcuts");
  await app.press(row("shortcuts"));
  await app.wait(200);
  expect([app.count("id:built-shortcuts"), app.count("id:built-about")]).toEqual([1, 0]);
  await app.press(row("about"));
  await app.wait(200);
  expect([app.count("id:built-shortcuts"), app.count("id:built-about")]).toEqual([0, 1]);
});

test("pointing at Routing or Git builds nothing, because they act as they mount", async () => {
  const app = await open("ahead");
  for (const page of ["routing", "git"]) {
    await app.hover(`id:settings-view-nav-${page}`);
    await app.wait(200);
    expect(app.count(`id:built-${page}`)).toBe(0);
  }
});
