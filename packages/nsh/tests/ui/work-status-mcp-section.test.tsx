import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/work-status-mcp-section/react.dark.layout.json";
import reactLight from "../../units/work-status-mcp-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "work-status-mcp-section";
const open = (state: string) => openUnit(unit, {}, { state });

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the React MCP panel has the same height and fill, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const section = reference.nodes.find((node: { testID: string | null }) => node.testID === "mcp-section");
    expect(section).toBeDefined();
    expectReactBox({ id: section?.testID, height: app.layout("id:mcp-section")?.height }, { id: section?.testID, height: section?.bounds.height });
    expectReactBox({ id: "mcp-section", fill: app.viewStyle("id:mcp-section")?.backgroundColor ?? null }, {
      id: "mcp-section", fill: section?.background,
    });
  });
}

describe("WorkStatusMcpSection", () => {
  test("reads and toggles a prepared Chat's own directory", async () => {
    const app = await open("prepared");
    expect(probeCount(app, "refresh:/chats/prepared:60000:true")).toBe(1);
    const toggle = "id:mcp-section-fixture-switch";
    expect(app.accessibility(toggle)?.role).toBe("switch");
    expect(app.accessibility(toggle)?.label).toBe("Toggle fixture");
    await app.press(toggle);
    expect(probeCount(app, "toggle:fixture:true:/chats/prepared")).toBe(1);
    expect(app.accessibility(toggle)?.checked).toBe("true");
  });

  test("a failed Chat preparation never falls back to the previous Chat's MCP connection", async () => {
    const app = await open("prepare-failed");
    expect(app.count("id:mcp-section")).toBe(0);
    expect(probeCount(app, "refresh:/proj-a:60000:true")).toBe(0);
    expect(probeCount(app, "refresh:/chats/prepared:60000:true")).toBe(0);
  });

  test("a pinned session reads its own directory while the main Chat is a draft", async () => {
    const app = await open("pinned");
    expect(probeCount(app, "refresh:/chats/pinned:60000:true")).toBe(1);
    expect(probeCount(app, "refresh:/chats/prepared:60000:true")).toBe(0);
  });

  test("reads and toggles the servers of its store when nothing hands it any", async () => {
    const app = await openUnit(unit, {}, { state: "base", source: "store" });
    expect(app.texts()).toContain("1/4");
    expect(probeCount(app, "store-refresh:/proj-a")).toBe(1);
    await app.press("id:mcp-section-archive-switch");
    expect(probeCount(app, "store-toggle:archive:true:/proj-a")).toBe(1);
  });

  test("an open sign-in survives new data for the card's other sections", async () => {
    const app = await openUnit(unit, {}, { state: "base", source: "store", list: "true" });
    await app.press("id:list-mcp-docs-signin");
    await app.waitFor("id:list-mcp-docs-oauth-mcp_docs-code-input");
    await app.press("id:new-data");
    expect(app.count("id:list-mcp-docs-oauth-mcp_docs-code-input")).toBe(1);
    expect(probeCount(app, "oauth:mcp_docs")).toBe(1);
    expect(probeCount(app, "store-refresh:/proj-a")).toBe(1);
  });

  test("failure keeps the switch unchecked and usable and shows the actual error", async () => {
    const app = await open("toggle-failed");
    const toggle = "id:mcp-section-archive-switch";
    await app.press(toggle);
    await app.waitFor("text:Server refused to start");
    expect(app.accessibility(toggle)?.checked).toBe("false");
    expect(app.enabled(toggle)).toBe(true);
    await app.press(toggle);
    expect(probeCount(app, "toggle:archive:true:/proj-a")).toBe(2);
  });

  for (const action of ["signin", "switch"]) {
    test(`${action} opens inline OAuth for the server without turning it on`, async () => {
      const app = await open("base");
      await app.press(`id:mcp-section-docs-${action}`);
      await app.waitFor("id:mcp-section-docs-oauth-mcp_docs-code-input");
      expect(app.count("id:mcp-section-docs-auth")).toBe(1);
      expect(probeCount(app, "oauth:mcp_docs")).toBe(1);
      expect(probeCount(app, "toggle:docs:true:/proj-a")).toBe(0);
    });
  }

  test("folding releases in-row OAuth and reopening requires a fresh action", async () => {
    const app = await open("base");
    await app.press("id:mcp-section-docs-signin");
    await app.waitFor("id:mcp-section-docs-oauth-mcp_docs-code-input");
    await app.press("id:mcp-section-toggle");
    await app.press("id:mcp-section-toggle");
    expect(app.count("id:mcp-section-docs-auth")).toBe(0);
    expect(probeCount(app, "connect:docs:/proj-a")).toBe(0);
  });

  test("Failed retries the same server and updates the connected count", async () => {
    const app = await open("base");
    expect(app.texts()).toContain("1/4");
    await app.press("id:mcp-section-reports-retry");
    expect(probeCount(app, "toggle:reports:true:/proj-a")).toBe(1);
    expect(app.texts()).toContain("2/4");
  });
});
