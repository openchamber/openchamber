import { useLayoutEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { IntegrationsCatalogView } from "@/components/views/IntegrationsCatalogView";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { CATALOG_CATEGORY_ORDER, CATALOG_ENTRIES } from "@/lib/integrations-catalog/registry";
import { opencodeClient } from "@/lib/opencode/client";
import type { Integration } from "@/lib/opencode/model";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { usePluginsStore } from "@/stores/usePluginsStore";
import { useSkillsStore } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { catalogDirectory, catalogFrames, catalogPdfSkill, catalogServers, catalogStatuses, outsideCatalogSkills } from "../../../src/ui/integrations-catalog-view.states";

function FixtureContent() {
  const { t, label } = useI18n();
  const ui = useUIStore.getState();
  const tag = (root: HTMLElement) => {
    const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);
    const named = (parent: Element | null, selector: string, name: string) =>
      [...parent?.querySelectorAll(selector) ?? []].find((element) => element.getAttribute("aria-label") === name || element.textContent?.trim() === name);

    for (const { id } of catalogFrames) {
      const page = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      if (!page) continue;
      set(page, id);
      const rail = page.querySelector("aside");
      const main = page.querySelector("main");
      const back = main?.querySelector("nav button");
      const title = main?.querySelector("h1");
      set(rail, `${id}-rail`);
      set(main, `${id}-main`);
      set(back, `${id}-detail-back`);
      set(named(rail, "button", t("integrationsCatalog.rail.discover")), `${id}-rail-discover`);
      set(named(rail, "p", t("integrationsCatalog.rail.installedEmpty")), `${id}-rail-empty`);
      for (const entry of CATALOG_ENTRIES) set(named(rail, "button", entry.name), `${id}-rail-${entry.id}`);

      if (back) {
        set(back.closest("nav")?.parentElement, `${id}-detail`);
        set(named(main, "button", t("integrationsCatalog.action.install")), `${id}-detail-install`);
        set(named(main, "button", t("integrationsCatalog.action.installing")), `${id}-detail-install`);
        set(named(main, "button", t("integrationsCatalog.action.manage")), `${id}-detail-manage`);
        set(named(main, "button", t("integrationsCatalog.action.more")), `${id}-detail-more`);
        set(named(main, "a", t("integrationsCatalog.token.getToken")), `${id}-token-help`);
        set(main?.querySelector("input[type=password]"), `${id}-token`);
        for (const entry of CATALOG_ENTRIES) {
          for (const input of entry.inputs ?? []) set(main?.querySelector(`#catalog-input-${entry.id}-${input.id}`), `${id}-input-${input.id}`);
        }
        if (title) {
          const entry = CATALOG_ENTRIES.find(({ name }) => name === title.textContent);
          if (entry) set(main?.querySelector(`a[href="${entry.homepage}"]`), `${id}-detail-website`);
        }
        continue;
      }

      set(title?.parentElement?.parentElement, `${id}-browse`);
      set(main?.querySelector("input"), `${id}-search`);
      set(named(main, "button", t("integrationsCatalog.category.all")), `${id}-category-all`);
      const categories = CATALOG_CATEGORY_ORDER.map((category) => [category, t(`integrationsCatalog.category.${category}`)] as const);
      for (const [category, text] of categories) set(named(main, "button", text), `${id}-category-${category}`);
      const noMatches = main?.querySelector("p.text-center");
      set(noMatches, `${id}-no-matches`);
      for (const section of main?.querySelectorAll("section") ?? []) {
        const heading = section.querySelector("h2");
        const caption = heading?.textContent?.trim() ?? "";
        const category = categories.find(([, text]) => caption.replace(/\s*\d+$/, "") === text)?.[0];
        const group = category ?? (caption === t("integrationsCatalog.section.featured") ? "featured" : "results");
        if (category) set(heading?.querySelector("button"), `${id}-heading-${category}`);
        for (const row of section.querySelectorAll('[role="button"]')) {
          const name = row.querySelector("span.font-medium")?.textContent;
          const entry = CATALOG_ENTRIES.find((candidate) => candidate.name === name);
          if (!entry) continue;
          const rowId = `${id}-${group}-row-${entry.id}`;
          set(row, rowId);
          set(named(row, "button", t("integrationsCatalog.action.installNamed", { name: entry.name })), `${rowId}-install`);
        }
      }
    }

    set(named(document.body, '[role="menuitem"]', t("integrationsCatalog.action.uninstall")), "catalog-detail-uninstall");
    const dialog = document.body.querySelector('[role="dialog"]');
    set(dialog, "catalog-confirm");
    set(named(dialog, "button", t("integrationsCatalog.plugin.confirm.cancel")), "catalog-confirm-cancel");
    set(named(dialog, "button", t("integrationsCatalog.action.install")), "catalog-confirm-install");
    set(named(dialog, "button", t("integrationsCatalog.uninstall.confirm")), "catalog-confirm-uninstall");
    for (const child of document.body.children) {
      if (child !== root && !child.contains(root) && child.querySelector('[data-testid="catalog-confirm"], [data-testid="catalog-detail-uninstall"]')) {
        root.append(child);
      }
    }
  };
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => tag(root);
    const observer = new MutationObserver(run);
    observer.observe(document.body, { childList: true, subtree: true });
    run();
    return () => observer.disconnect();
  });

  return (
    <>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex gap-2">
          <Button data-testid="catalog-fixture-clear" onClick={() => {
            useMcpConfigStore.setState({ mcpServers: [] });
            useMcpStore.setState({ byDirectory: {} });
            useSkillsStore.setState({ skills: outsideCatalogSkills });
          }}>{t("integrationsCatalog.category.all")}</Button>
          <Button data-testid="catalog-fixture-skill" onClick={() => useSkillsStore.setState({ skills: [...outsideCatalogSkills, catalogPdfSkill] })}>{t("integrationsCatalog.status.skill")}</Button>
          <Button data-testid="catalog-fixture-close" onClick={() => ui.setArchivePageOpen(true)}>{t("mobile.surface.closeAria")}</Button>
          <Button data-testid="catalog-fixture-open" onClick={() => ui.setIntegrationsCatalogOpen(true)}>{t("integrationsCatalog.page.title")}</Button>
          <Button data-testid="catalog-fixture-ar" onClick={() => void useI18nStore.getState().setLocale("ar")}>{label("ar")}</Button>
        </div>
        {catalogFrames.map(({ id, width, height, direction }) => (
          <div key={id} dir={direction} className="relative" data-testid={`${id}-frame`} style={{ width, height }}>
            <IntegrationsCatalogView />
          </div>
        ))}
      </div>
      <Toaster />
    </>
  );
}

export function IntegrationsCatalogViewFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const directory = useDirectoryStore.getState();
    const mcpConfig = useMcpConfigStore.getState();
    const mcp = useMcpStore.getState();
    const plugins = usePluginsStore.getState();
    const skills = useSkillsStore.getState();
    const sdk = opencodeClient.getScopedSdkClient(catalogDirectory);
    const previousList = sdk.integration.list;
    const signInIntegrations: Integration[] = catalogServers.map(({ name }, index) => {
      const id = `mcp_${index.toString(16).padStart(16, "0")}`;
      return { id, name, metadata: { source: "mcp" }, methods: [{ id, type: "oauth", label: name }], connections: [] };
    });
    const result = { location: { directory: catalogDirectory }, data: signInIntegrations };
    sdk.integration.list = async () => result;
    useDirectoryStore.setState({ currentDirectory: catalogDirectory });
    useMcpStore.setState({ byDirectory: { [catalogDirectory]: catalogStatuses }, refresh: async () => undefined, connect: async () => undefined });
    useMcpConfigStore.setState({
      mcpServers: [...catalogServers],
      loadMcpConfigs: async () => true,
      createMcp: async (draft) => {
        if (draft.name === "azure-devops") return new Promise(() => undefined);
        if (draft.name === "deepwiki") return { ok: false };
        const next = { name: draft.name, scope: draft.scope, type: draft.type, url: draft.url };
        useMcpConfigStore.setState((state) => ({ mcpServers: [...state.mcpServers, next] }));
        return { ok: true };
      },
      deleteMcp: async (name) => {
        useMcpConfigStore.setState((state) => ({ mcpServers: state.mcpServers.filter((server) => server.name !== name) }));
        return { ok: true };
      },
    });
    usePluginsStore.setState({ entries: [], registryInfo: {}, loadPlugins: async () => true, createEntry: async () => ({ ok: true }) });
    useSkillsStore.setState({ skills: outsideCatalogSkills, loadSkills: async () => true });
    ui.setIntegrationsCatalogOpen(true);
    setReady(true);

    return () => {
      sdk.integration.list = previousList;
      useUIStore.setState(ui);
      useDirectoryStore.setState(directory);
      useMcpConfigStore.setState(mcpConfig);
      useMcpStore.setState(mcp);
      usePluginsStore.setState(plugins);
      useSkillsStore.setState(skills);
    };
  }, []);
  return ready ? <I18nProvider><FixtureContent /></I18nProvider> : null;
}
