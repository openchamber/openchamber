import { useLayoutEffect, useState } from "react";

import { SkillsCatalogPage } from "@/components/sections/skills/catalog/SkillsCatalogPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSkillsStore } from "@/stores/useSkillsStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { catalogData, fixtureDirectory, skillsCatalogState } from "../../../src/ui/skills-catalog-page.states";
import type { SkillsMode } from "../../../src/ui/skills-catalog-page";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const state = skillsCatalogState(new URLSearchParams(location.search).get("state") ?? "");
const api = createWebAPIs();
const pending = () => new Promise<Response>(() => undefined);

export function SkillsCatalogPageFixture() {
  const [mode, setMode] = useState<SkillsMode>(state.mode);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const { projects, activeProjectId } = useProjectsStore.getState();
    const { deleteSkill } = useSkillsStore.getState();
    const data = catalogData(state);
    useProjectsStore.setState({ projects: [{ id: "fixture", path: fixtureDirectory }], activeProjectId: "fixture" });
    useSkillsStore.setState({ deleteSkill: async (name) => {
      if (!state.canDelete) return false;
      for (const [id, list] of Object.entries(data.itemsBySource)) data.itemsBySource[id] = list.map((item) => item.skillName === name ? { ...item, installed: undefined } : item);
      return true;
    } });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      switch (url.pathname) {
        case "/api/config/skills/catalog":
          if (state.kind === "loading") return pending();
          if (data.lastCatalogError && state.kind === "error") return Promise.resolve(Response.json({ ok: false, error: data.lastCatalogError }, { status: 500 }));
          return Promise.resolve(Response.json({ ok: true, sources: data.sources }));
        case "/api/config/skills/catalog/source": {
          if (state.kind === "source-loading") return pending();
          const id = url.searchParams.get("sourceId") ?? "";
          if (data.lastCatalogError && id.startsWith("custom:")) return Promise.resolve(Response.json({ ok: false, error: data.lastCatalogError }, { status: 403 }));
          return Promise.resolve(Response.json({ ok: true, items: data.itemsBySource[id] ?? [] }));
        }
        case "/api/config/settings":
        case "/api/config/skills-catalog-settings":
          if (method === "PUT" || method === "PATCH") data.sources = data.sources.filter((source) => !source.id.startsWith("custom:"));
          return Promise.resolve(Response.json({ projects: [{ id: "fixture", path: fixtureDirectory }], activeProjectId: "fixture", skillCatalogs: data.sources.filter((source) => source.id.startsWith("custom:")) }));
        case "/api/config/skills/catalog/identities": return Promise.resolve(Response.json([]));
        default: return original(input, init);
      }
    };
    setReady(true);
    return () => { globalThis.fetch = original; useProjectsStore.setState({ projects, activeProjectId }); useSkillsStore.setState({ deleteSkill }); };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width, padding: 16 }}>
            <Tag id={state.id}><div>{ready ? <SkillsCatalogPage mode={mode} onModeChange={setMode} showModeTabs={state.tabs} /> : null}</div></Tag>
            <Tagger apply={(root) => {
              const scope = root.querySelector(`[data-testid="${state.id}"]`);
              const labels = useI18nStore.getState().dictionary;
              scope?.querySelector('[data-settings-item="skills.catalog.search"] input')?.setAttribute("data-testid", `${state.id}-search`);
              scope?.querySelector('[data-settings-item="skills.catalog.add-catalog"]')?.setAttribute("data-testid", `${state.id}-add`);
              const titles = { clear: labels["settings.skills.catalog.page.search.clear"], refresh: labels["settings.skills.catalog.page.actions.refreshTitle"], remove: labels["settings.skills.catalog.page.actions.removeCatalogTitle"] };
              for (const [id, title] of Object.entries(titles)) [...scope?.querySelectorAll("button[title]") ?? []].find((item) => item.getAttribute("title") === title)?.setAttribute("data-testid", `${state.id}-${id}`);
            }} />
            <PortalsInFixture />
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
