import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { MCP_DRAFT_OAUTH_UNSET } from "@/components/sections/mcp/mcpDraft";

import { t } from "../../src/lib/i18n";
import { mcpGridCases } from "../../src/ui/mcp-grid.states";
import reactDark from "../../units/mcp-grid/react.dark.layout.json";
import reactLight from "../../units/mcp-grid/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const unit = "mcp-grid";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });
const runtimeName = "opencode_console";

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("MCP settings grid", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the settings panels match React in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id } of mcpGridCases()) {
        const row: ReferenceRow | undefined = reference.nodes.find((candidate: ReferenceRow) => candidate.testID === id);
        expect(row).toBeDefined();
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: row?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: row?.background });
      }
      const empty = t("settings.mcp.grid.empty");
      expect(app.texts()).toContain(empty);
      expect(reference.nodes.some((row: ReferenceRow) => row.text?.includes(empty))).toBe(true);
    });
  }

  test("a runtime-reported server is a read-only card beside the configured server", async () => {
    const app = await openCase("configured-and-runtime");
    expect(app.count(target("configured-and-runtime-row-docs"))).toBe(1);
    expect(app.count(target(`configured-and-runtime-row-${runtimeName}`))).toBe(1);
    expect(app.texts()).toContain(runtimeName);
    expect(app.texts()).toContain(t("settings.mcp.grid.runtimeProvided"));
    expect(app.accessibility(target(`configured-and-runtime-row-${runtimeName}`))?.role ?? null).not.toBe("button");
    expect(app.accessibility(target(`configured-and-runtime-row-${runtimeName}-card`))?.role ?? null).not.toBe("button");
    expect(app.count(`label:${t("settings.mcp.grid.actionsAria", { name: runtimeName })}`)).toBe(0);
    await app.press(target("configured-and-runtime-row-docs-card"));
    expect(probeCount(app, `${unit}-configured-and-runtime:draft:null`)).toBe(1);
    expect(probeCount(app, `${unit}-configured-and-runtime:select:docs`)).toBe(1);
    expect(probeCount(app, `${unit}-configured-and-runtime:select:${runtimeName}`)).toBe(0);
  });

  test("runtime-only cards wait for the catalog or a definite configuration error", async () => {
    const pending = await openCase("catalogue-pending");
    expect(pending.count(target(`catalogue-pending-row-${runtimeName}`))).toBe(0);
    expect(pending.count(target("catalogue-pending-toolbar-search"))).toBe(0);
    const failed = await openCase("config-failed");
    await failed.waitFor(target("config-failed-unavailable"));
    expect(failed.texts()).toContain(t("common.unavailable"));
    expect(failed.count(target(`config-failed-row-${runtimeName}`))).toBe(1);
    expect(failed.count(target("config-failed-add"))).toBe(0);
  });

  test("search includes local commands and remote URLs, hides Add, and reports no matches", async () => {
    const local = await openCase("search-local-command");
    const search = target("search-local-command-toolbar-search");
    expect(local.accessibility(`${search} >> label:${t("settings.mcp.grid.searchPlaceholder")}`)?.name).toBe(t("settings.mcp.grid.searchPlaceholder"));
    expect(local.count(target("search-local-command-row-workspace"))).toBe(1);
    expect(local.count(target("search-local-command-row-docs"))).toBe(0);
    expect(local.count(target("search-local-command-add"))).toBe(0);
    await local.clear(search);
    await local.type(search, "example.invalid");
    expect(local.count(target("search-local-command-row-docs"))).toBe(1);
    expect(local.count(target("search-local-command-row-workspace"))).toBe(0);
    const missing = await openCase("search-none");
    expect(missing.texts()).toContain(t("settings.mcp.grid.noMatches", { query: "this does not match" }));
    const whitespace = await openCase("search-whitespace");
    expect(whitespace.count(target("search-whitespace-add"))).toBe(1);
  });

  test("Add starts a local user draft with an unused name", async () => {
    const app = await openCase("missing-status");
    const add = target("missing-status-add");
    expect(app.accessibility(add)?.role).toBe("button");
    await app.press(add);
    const name = "new-mcp-server-1";
    const expected = {
      name, scope: "user", type: "local", command: [], url: "", environment: [], headers: [],
      ...MCP_DRAFT_OAUTH_UNSET, oauthAuthServerMetadataUrl: "", protocol: "auto", timeoutStartup: "", timeoutCatalog: "",
      timeoutExecution: "", codemode: "default", disabled: false,
    };
    expect(probeCount(app, `${unit}-missing-status:draft:${JSON.stringify(expected)}`)).toBe(1);
    expect(probeCount(app, `${unit}-missing-status:select:${name}`)).toBe(1);
  });

  test("Refresh calls the selected directory once and stays disabled until the spinner can finish", async () => {
    const app = await openCase("refresh-error");
    const refresh = target("refresh-error-refresh");
    expect(app.accessibility(refresh)?.name).toBe(t("settings.mcp.sidebar.actions.refreshStatusAria"));
    expect(app.accessibility(refresh)?.role).toBe("button");
    await app.press(refresh);
    expect(app.accessibility(refresh)?.disabled).toBe(true);
    await pressDisabled(app, refresh);
    expect(probeCount(app, `${unit}-refresh-error:refresh:/workspace/refresh-error:true`)).toBe(1);
    await app.waitUntil(() => app.enabled(refresh));
  });

  test("Cancel leaves the server; confirming deletes only the named server in the selected scope", async () => {
    const part = "configured-and-runtime";
    const app = await openCase(part);
    const row = target(`${part}-row-docs`);
    const dialog = target(`${part}-delete-dialog`);
    const menuItem = target(`${part}-row-docs-delete-context`);
    await app.rightClick(row);
    await app.press(menuItem);
    expect(app.texts()).toContain(t("settings.mcp.page.deleteDialog.title", { name: "docs" }));
    expect(app.accessibility(target(`${part}-cancel-delete`))?.name).toBe(t("settings.common.actions.cancel"));
    await app.press(target(`${part}-cancel-delete`));
    expect(app.count(dialog)).toBe(0);
    expect(probeCount(app, `${unit}-${part}:delete:docs:/workspace/${part}`)).toBe(0);
    await app.rightClick(row);
    await app.press(menuItem);
    await app.press(target(`${part}-confirm-delete`));
    expect(probeCount(app, `${unit}-${part}:delete:docs:/workspace/${part}`)).toBe(1);
    expect(app.count(row)).toBe(0);
    expect(app.count(target(`${part}-row-${runtimeName}`))).toBe(1);
  });

  test("pending deletion locks both actions, while a failed deletion remains open", async () => {
    for (const part of ["delete-pending", "delete-failed", "delete-reload-failed"]) {
      const app = await openCase(part);
      await app.rightClick(target(`${part}-row-docs`));
      await app.press(target(`${part}-row-docs-delete-context`));
      await app.press(target(`${part}-confirm-delete`));
      expect(probeCount(app, `${unit}-${part}:delete:docs:/workspace/${part}`)).toBe(1);
      if (part === "delete-pending") {
        expect(app.accessibility(target(`${part}-confirm-delete`))?.disabled).toBe(true);
        expect(app.accessibility(target(`${part}-cancel-delete`))?.disabled).toBe(true);
        await app.keyboard.press("escape");
        expect(app.count(target(`${part}-delete-dialog`))).toBe(1);
      } else if (part === "delete-failed") {
        expect(app.count(target(`${part}-row-docs`))).toBe(1);
        expect(app.count(target(`${part}-delete-dialog`))).toBe(1);
      } else {
        expect(app.count(target(`${part}-row-docs`))).toBe(0);
        expect(app.count(target(`${part}-delete-dialog`))).toBe(0);
      }
    }
  });
});
