import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mcpDirectory, mcpName } from "../../src/ui/mcp-page.states";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (state: string) => openUnit("mcp-page", {}, { state: `mcp-page-${state}` });
const write = (name: string, url: string) => `update:${name}:${url}:false:${mcpDirectory}`;
const url = "id:mcp-page-echo-url";

describe("McpPage editing", () => {
  test("an edit waiting behind a running save reaches its own server after another one opens", async () => {
    const app = await open("echo");
    await app.clear(url);
    await app.type(url, "https://first.test");
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, write(mcpName, "https://first.test")) === 1);
    await app.clear(url);
    await app.type(url, "https://second.test");
    await app.keyboard.press("tab");
    expect(probeCount(app, write(mcpName, "https://second.test"))).toBe(0);
    await app.press("id:mcp-switch");
    await app.press("id:mcp-release");
    await app.waitUntil(() => probeCount(app, write(mcpName, "https://second.test")) === 1);
    expect(probeCount(app, "update:other:")).toBe(0);
  });

  test("a waiting edit is saved after going back to the list of servers", async () => {
    const app = await open("echo");
    await app.clear(url);
    await app.type(url, "https://first.test");
    await app.keyboard.press("tab");
    await app.clear(url);
    await app.type(url, "https://second.test");
    await app.press(`label:${t("settings.mcp.page.back")}`);
    expect(app.count(url)).toBe(0);
    await app.press("id:mcp-release");
    await app.waitUntil(() => probeCount(app, write(mcpName, "https://second.test")) === 1);
  });

  test("a timeout takes only what a number can hold", async () => {
    const app = await open("base");
    await app.press("id:mcp-page-base-advanced");
    const timeout = "id:mcp-page-base-timeoutCatalog";
    await app.type(timeout, "12ab3");
    expect(app.value(timeout)).toBe("123");
  });
});
