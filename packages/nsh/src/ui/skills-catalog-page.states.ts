import type { SkillsCatalogItem, SkillsCatalogSource } from "@/lib/api/types";
import type { SkillsMode } from "./skills-catalog-page";

export const publicSource = { id: "public", label: "Public tools", source: "https://github.com/example/tools", stars: 1450, sourceType: "github" } satisfies SkillsCatalogSource;
export const customSource = { id: "custom:work", label: "Командний каталог", source: "https://github.com/example/team", sourceType: "github" } satisfies SkillsCatalogSource;
export const fixtureDirectory = "/workspace/catalog";
export const catalogFailure = "The catalog host could not be reached.";
const item = (source: SkillsCatalogSource, skillName: string, options: Partial<SkillsCatalogItem> = {}): SkillsCatalogItem => ({
  sourceId: source.id, repoSource: source.source, skillDir: skillName, skillName, installable: true, ...options,
});
export const sampleSkills = [
  item(publicSource, "release-notes", { description: "Draft a release note" }),
  item(publicSource, "terminal-help", { installed: { isInstalled: true, scope: "user", source: "opencode", installationId: "fixture-installation" } }),
  item(publicSource, "not-installable", { installable: false, warnings: ["The fixture has a missing manifest."] }),
  item(publicSource, "unknown-installation", { installed: { isInstalled: true } }),
  item(customSource, "release-review", { description: "Review a release" }),
];
type State = { id: string; width: number; rtl: boolean; mode: SkillsMode; tabs: boolean; kind: "ready" | "loading" | "source-loading" | "empty" | "error" | "auth"; custom: boolean; canDelete: boolean };
const state = (id: string, options: Partial<State> = {}): State => ({ id: `skills-catalog-page-${id}`, width: 760, rtl: false, mode: "external", tabs: true, kind: "ready", custom: false, canDelete: true, ...options });
export const skillsCatalogStates = [state("base"), state("empty", { kind: "empty" }), state("loading", { kind: "loading" }), state("source-loading", { kind: "source-loading" }),
  state("error", { kind: "error" }), state("auth", { kind: "auth", custom: true }), state("custom", { custom: true }), state("delete-failed", { canDelete: false }),
  state("manual", { mode: "manual" }), state("hidden-tabs", { tabs: false }), state("narrow", { width: 360 }), state("rtl", { rtl: true })];
export const skillsCatalogState = (name: string) => skillsCatalogStates.find(({ id }) => id === name) ?? skillsCatalogStates[0];
export function catalogData(state: State) {
  const sources = state.kind === "empty" || state.kind === "loading" || state.kind === "error" ? [] : state.custom ? [customSource, publicSource] : [publicSource, customSource];
  const itemsBySource = Object.fromEntries(sources.map(({ id }) => [id, state.kind === "ready" ? sampleSkills.filter((item) => item.sourceId === id) : []]));
  return {
    sources, itemsBySource,
    selectedSourceId: sources[0]?.id ?? null,
    loadedSourceIds: Object.fromEntries(sources.map(({ id }) => [id, state.kind === "ready"])),
    isLoadingCatalog: state.kind === "loading",
    isLoadingSource: state.kind === "source-loading",
    lastCatalogError: state.kind === "error" || state.kind === "auth" ? { kind: state.kind === "auth" ? "authRequired" : "networkError", message: catalogFailure } : null,
  };
}
