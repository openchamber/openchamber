import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { catalogDirectory, catalogFrames } from "../../src/ui/integrations-catalog-view.states";
import reactDark from "../../units/integrations-catalog-view/react.dark.layout.json";
import reactLight from "../../units/integrations-catalog-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("integrations-catalog-view");

describe("IntegrationsCatalogView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("integrations-catalog-view", { colorScheme: scheme });
      for (const { id } of catalogFrames) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React catalog frame ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await open();
    const texts = app.texts();
    for (const text of ["Integrations", "Discover", "Featured", "Linear"]) {
      expect(reactLight.nodes.some((node: { text?: string | null }) => node.text?.includes(text))).toBe(true);
      expect(texts).toContain(text);
    }
  });

  test("opens details from featured or the installed rail, and restores the browse search", async () => {
    const app = await open();
    expect(app.accessibility("id:catalog-featured-row-linear")?.role).toBe("button");
    expect(app.shows("id:catalog-rail-notion")).toBe(true);
    await app.press("id:catalog-featured-row-linear");
    expect(app.texts()).toContain("Waiting for sign-in to finish…");
    expect(app.shows("id:catalog-browse")).toBe(false);
    await app.press("id:catalog-detail-back");
    await app.type("id:catalog-search", "Playwright");
    await app.press("id:catalog-results-row-playwright");
    expect(app.texts()).toContain("Needs Node.js (npx). Runs on the machine OpenCode runs on. First start may take a while.");
    await app.press("id:catalog-detail-back");
    expect(app.value("id:catalog-search")).toBe("Playwright");
  });

  test("filters by category, clears it on a second click, and hides categories during search", async () => {
    const app = await open();
    await app.press("id:catalog-category-code");
    expect(app.accessibility("id:catalog-category-code")?.pressed).toBe("true");
    expect(app.shows("id:catalog-code-row-github")).toBe(true);
    expect(app.shows("id:catalog-code-row-playwright")).toBe(false);
    await app.press("id:catalog-category-code");
    expect(app.accessibility("id:catalog-category-all")?.pressed).toBe("true");
    await app.type("id:catalog-search", "zzzxq-missing-catalog-entry");
    await app.waitUntil(() => app.texts().includes("Nothing matches “zzzxq-missing-catalog-entry”."));
    expect(app.shows("id:catalog-category-code")).toBe(false);
  });

  test("another full-page surface closes the catalog, and reopening resets its search", async () => {
    const app = await open();
    await app.type("id:catalog-search", "Linear");
    await app.press("id:catalog-fixture-close");
    expect(app.shows("id:catalog")).toBe(false);
    await app.press("id:catalog-fixture-open");
    expect(app.shows("id:catalog")).toBe(true);
    expect(app.value("id:catalog-search")).toBe("");
  });

  test("the catalog skill is installed only when the user's OpenCode copy exists", async () => {
    const app = await open();
    await app.press("id:catalog-fixture-clear");
    expect(app.texts()).toContain("Integrations you install show up here.");
    expect(app.shows("id:catalog-rail-openai-pdf")).toBe(false);
    await app.press("id:catalog-fixture-skill");
    expect(app.shows("id:catalog-rail-empty")).toBe(false);
    await app.press("id:catalog-rail-openai-pdf");
    expect(app.accessibility("id:catalog-rail-openai-pdf")?.pressed).toBe("true");
    expect(app.texts()).toContain("Skills");
  });

  test("shows failed, connected, disabled and idle connection states", async () => {
    const app = await open();
    for (const [id, status] of [["atlassian", "Failed"], ["figma", "Connected"], ["notion", "Disabled"], ["canva", "Not connected yet"]]) {
      await app.press(`id:catalog-rail-${id}`);
      expect(app.accessibility(`id:catalog-rail-${id}`)?.pressed).toBe("true");
      expect(app.shows(`id:catalog-connection-state >> text:${status}`)).toBe(true);
    }
  });

  test("requires a token before creating GitHub and never shows the token as text", async () => {
    const app = await open();
    await app.press("id:catalog-featured-row-github-install");
    const install = "id:catalog-detail-install";
    expect(app.accessibility(install)?.disabled).toBe(true);
    await expect(app.press(install)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "create:github:remote:https://api.githubcopilot.com/mcp/:")).toBe(0);
    await app.type("id:catalog-token", "fixture-example");
    expect(app.texts()).not.toContain("fixture-example");
    expect(app.enabled(install)).toBe(true);
  });

  test("creating a server sends the config, refreshes the directory and does not try to connect early", async () => {
    const app = await open();
    await app.type("id:catalog-search", "Redocly");
    await app.press("id:catalog-results-row-redocly");
    await app.press("id:catalog-detail-install");
    expect(probeCount(app, "create:redocly:remote:https://redocly.com/mcp:")).toBe(1);
    expect(probeCount(app, `refresh:${catalogDirectory}:true`)).toBe(1);
    expect(probeCount(app, `connect:redocly:${catalogDirectory}`)).toBe(0);
    expect(app.texts()).toContain("Redocly installed for all your projects");
  });

  test("reports a refused install and keeps a pending install disabled", async () => {
    const app = await open();
    await app.type("id:catalog-search", "DeepWiki");
    await app.press("id:catalog-results-row-deepwiki");
    await app.press("id:catalog-detail-install");
    expect(app.texts()).toContain("Could not install DeepWiki");
    await app.press("id:catalog-detail-back");
    await app.clear("id:catalog-search");
    await app.type("id:catalog-search", "Azure DevOps");
    await app.press("id:catalog-results-row-azure-devops");
    expect(app.enabled("id:catalog-detail-install")).toBe(false);
    await app.type("id:catalog-input-org", "fixture-org");
    await app.press("id:catalog-detail-install");
    expect(probeCount(app, "create:azure-devops:local::npx -y @azure-devops/mcp fixture-org")).toBe(1);
    expect(app.enabled("id:catalog-detail-install")).toBe(false);
  });

  test("Escape dismisses plugin installation, and confirming installs the exact package once", async () => {
    const app = await open();
    await app.type("id:catalog-search", "Langfuse");
    const add = "id:catalog-results-row-langfuse-plugin-install";
    const calls = "plugin:@langfuse/opencode-observability-plugin@^1:user";
    await app.press(add);
    await app.waitFor("id:catalog-confirm");
    await app.keyboard.press("escape");
    expect(app.shows("id:catalog-confirm")).toBe(false);
    expect(probeCount(app, calls)).toBe(0);
    await app.press(add);
    await app.press("id:catalog-confirm-install");
    expect(probeCount(app, calls)).toBe(1);
  });

  test("uninstall removes the selected MCP only after confirmation", async () => {
    const app = await open();
    await app.press("id:catalog-rail-figma");
    expect(app.accessibility("id:catalog-detail-more")?.name).toBe("More actions");
    await app.press("id:catalog-detail-more");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.waitFor("id:catalog-confirm");
    expect(probeCount(app, "remove:figma")).toBe(0);
    await app.press("id:catalog-confirm-uninstall");
    expect(probeCount(app, "remove:figma")).toBe(1);
    expect(app.shows("id:catalog-rail-figma")).toBe(false);
    expect(app.shows("id:catalog-rail-linear")).toBe(true);
  });

  test("scrolls details to their top and restores the browse offset on Back", async () => {
    const app = await open();
    const main = "id:catalog-main";
    const search = "id:catalog-search";
    const before = app.layout(search)?.y ?? Number.NaN;
    await app.scroll(main, 480);
    const scrolled = app.layout(search)?.y ?? Number.NaN;
    expect(scrolled).toBeLessThan(before);
    await app.press("id:catalog-rail-notion");
    expect(app.layout("id:catalog-detail-back")?.clipped).toBe(false);
    await app.press("id:catalog-detail-back");
    expect(app.layout(search)?.y).toBe(scrolled);
  });
});
