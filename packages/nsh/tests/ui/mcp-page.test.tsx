import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mcpDirectory, mcpEchoUrl, mcpName } from "../../src/ui/mcp-page.states";
import reactDark from "../../units/mcp-page/react.dark.layout.json";
import reactLight from "../../units/mcp-page/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const id = (state: string) => `mcp-page-${state}`;
const part = (state: string, name: string) => `id:${id(state)}-${name}`;
const open = (state: string) => openUnit("mcp-page", {}, { state: id(state) });

describe("McpPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the server page matches React's frame, labels and fill in ${scheme}`, async () => {
      const app = await openUnit("mcp-page", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id("base"));
      expect(expected).toBeDefined();
      if (!expected) return;
      expectReactBox({ id: id("base"), height: app.layout(`id:${id("base")}`)?.height }, { id: id("base"), height: expected.bounds.height });
      expectReactBox({ id: id("base"), fill: app.viewStyle(`id:${id("base")}`)?.backgroundColor ?? null }, {
        id: id("base"), fill: expected.background,
      });
      expectReactTexts(app, react.nodes);
    });
  }

  test("connected browser OAuth adds Authorize alongside Disconnect and Test", async () => {
    const app = await open("connected-oauth");
    expect(app.accessibility(part("connected-oauth", "authorize"))?.name).toBe(t("settings.mcp.page.actions.authorize"));
    expect(app.accessibility(part("connected-oauth", "connect"))?.name).toBe(t("settings.mcp.page.actions.disconnect"));
    expect(app.accessibility(part("connected-oauth", "test"))?.name).toBe(t("settings.mcp.page.actions.test"));
    const plain = await open("base");
    expect(plain.count(part("base", "authorize"))).toBe(0);
    expect(plain.accessibility(part("base", "connect"))?.name).toBe(t("settings.mcp.page.actions.disconnect"));
  });

  test("Authorize opens the sign-in card and stops automatic reconnect while it is active", async () => {
    for (const state of ["connected-oauth", "connected-multi-oauth"]) {
      const app = await open(state);
      await app.press(part(state, "authorize"));
      expect(app.texts()).toContain(t("settings.mcp.page.status.runtimeStatus"));
      expect(probeCount(app, "reconnect-allowed:false")).toBeGreaterThan(0);
      expect(probeCount(app, `connect:${mcpName}:${mcpDirectory}`)).toBe(0);
    }
  });

  test("the command is written once the field is left, not after each letter", async () => {
    const app = await open("local");
    const field = `${part("local", "command")}-input-field`;
    await app.type(field, " --now");
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain("command:");
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, "command:fixture-tool --help --now") === 1);
  });

  test("a failed server offers reauthorization only when a browser method exists", async () => {
    const oauth = await open("sign-in-again");
    expect(oauth.shows(part("sign-in-again", "sign-in-again"))).toBe(true);
    expect(oauth.count(part("sign-in-again", "connect"))).toBe(0);
    const plain = await open("failed");
    expect(plain.shows(part("failed", "connect"))).toBe(true);
    expect(plain.count(part("failed", "sign-in-again"))).toBe(0);
    const waiting = await open("needs-auth");
    expect(waiting.accessibility(part("needs-auth", "connect"))?.name).toBe(t("settings.mcp.page.actions.connect"));
  });

  test("the current form gate prevents reconnect before disabled state is persisted", async () => {
    const app = await open("saved-credential");
    expect(probeCount(app, "reconnect-allowed:true")).toBeGreaterThan(0);
    const toggle = `role:checkbox[${t("settings.mcp.page.server.enableAria")}]`;
    expect(app.accessibility(toggle)?.checked).toBe("true");
    await app.press(toggle);
    expect(app.accessibility(toggle)?.checked).toBe("false");
    expect(probeCount(app, "reconnect-allowed:false")).toBeGreaterThan(0);
    const disabled = await open("disabled");
    expect(probeCount(disabled, "reconnect-allowed:true")).toBe(0);
    expect(disabled.accessibility(part("disabled", "sign-in-again"))?.disabled).toBe(true);
  });

  test("advanced toggles the remote metadata field, with an invalid URL explained", async () => {
    const app = await open("base");
    const field = part("base", "metadata-url");
    expect(app.count(field)).toBe(0);
    await app.press(part("base", "advanced"));
    expect(app.count(field)).toBe(1);
    expect(app.texts()).not.toContain(t("settings.mcp.page.advanced.oauthMetadataUrlInvalid"));
    await app.type(field, "not a URL");
    expect(app.texts()).toContain(t("settings.mcp.page.advanced.oauthMetadataUrlInvalid"));
  });

  test("the status words follow the server while its page stays open", async () => {
    const app = await open("failed");
    const failed = `● ${t("settings.mcp.page.status.label.failed")}`;
    const connected = `● ${t("settings.mcp.page.status.label.connected")}`;
    expect(app.texts().filter((text) => text === failed)).toHaveLength(2);
    await app.press(part("failed", "connect"));
    await app.waitUntil(() => !app.texts().includes(failed));
    expect(app.texts()).toContain(connected);
    await app.press(part("failed", "connect"));
    await app.waitUntil(() => app.texts().includes("● disabled"));
    expect(app.texts()).not.toContain(connected);
  });

  test("delete sends the exact name and directory", async () => {
    const app = await open("base");
    await app.press(part("base", "delete"));
    await app.press(part("base", "delete-confirm"));
    expect(probeCount(app, `delete:${mcpName}:${mcpDirectory}`)).toBe(1);
  });

  test("a catalog echo keeps a newer draft until its own save completes", async () => {
    const app = await open("echo");
    const url = part("echo", "url");
    const write = (value: string) => `update:${mcpName}:${value}:false:${mcpDirectory}`;
    await app.clear(url);
    await app.type(url, `${mcpEchoUrl} `);
    await app.keyboard.press("tab");
    await app.clear(url);
    await app.type(url, "https://newer.test");
    expect(probeCount(app, write(`${mcpEchoUrl} `))).toBe(1);
    expect(probeCount(app, write("https://newer.test"))).toBe(0);
    await app.press("id:mcp-echo");
    expect(app.value(url)).toBe("https://newer.test");
    await app.press("id:mcp-release");
    await app.press("id:mcp-echo");
    expect(app.value(url)).toBe("https://newer.test");
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, write("https://newer.test")) === 1);
    await app.press("id:mcp-release");
    expect(probeCount(app, write(`${mcpEchoUrl} `))).toBe(1);
    await app.press("id:mcp-echo");
    expect(app.value(url)).toBe(mcpEchoUrl);
    await app.press("id:mcp-switch");
    expect(app.value(url)).toBe(`${mcpEchoUrl} `);
  });
});
