import { host, signal, View } from "nsh";

import { SkillsCatalogPage } from "../../src/ui/skills-catalog-page";
import type { SkillsCatalogModel, SkillsMode } from "../../src/ui/skills-catalog-page";
import { catalogData, fixtureDirectory, skillsCatalogState } from "../../src/ui/skills-catalog-page.states";
import { probe } from "../probe";

export function SkillsCatalogPageFixture() {
  const state = skillsCatalogState(String(host.params.state ?? ""));
  const mode = signal<SkillsMode>(state.mode);
  const initial = catalogData(state);
  const selected = signal<string | null>(initial.selectedSourceId);
  const sources = signal(initial.sources);
  const items = signal(initial.itemsBySource);
  const model: SkillsCatalogModel = {
    ...initial,
    get sources() { return sources(); },
    get selectedSourceId() { return selected(); },
    get itemsBySource() { return items(); },
    setSelectedSource: (id) => { selected.set(id); probe(`source:${id}`)(); },
    loadCatalog: async (options) => { probe(`load-catalog:${!!options?.refresh}`)(); return true; },
    loadSource: async (id, options) => { probe(`load-source:${id}:${!!options?.refresh}`)(); return true; },
  };
  const project = { id: "fixture", path: fixtureDirectory, label: "catalog" };
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View style={{ width: state.width - 32 }}>
        <SkillsCatalogPage testID={state.id} mode={mode()} showModeTabs={state.tabs} onModeChange={(next) => { mode.set(next); probe(`mode:${next}`)(); }} catalog={model}
          projectSelector={{ target: { machine: null, directory: fixtureDirectory, directories: [fixtureDirectory] }, projectChoices: [project] }}
          settingsDirectory={fixtureDirectory} hasCheckout onOpenUrl={(url) => probe(`open:${url}`)()}
          deleteSkill={async (name, dir, location) => {
            probe(`delete:${name}:${dir}:${location?.scope}:${location?.source}:${location?.installationId}`)();
            if (!state.canDelete) return false;
            items.set(Object.fromEntries(Object.entries(items()).map(([id, list]) => [id, list.map((item) => item.skillName === name ? { ...item, installed: undefined } : item)])));
            return true;
          }}
          saveRemovedCatalog={async (id, dir) => { probe(`remove:${id}:${dir}`)(); const remaining = sources().filter((source) => source.id !== id); sources.set(remaining); selected.set(remaining[0]?.id ?? null); return true; }} />
      </View>
    </View>
  );
}
