import { colorScheme, host, platform, signal, Text, View } from "nsh";

import type { ProjectEntry } from "@/lib/api/types";
import { getDefaultTheme } from "@/lib/theme/themes";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MagicPromptsPage, type MagicPromptApi } from "../../src/ui/magic-prompts-page";
import { GLOBAL_INSTRUCTIONS, GLOBAL_VISIBLE, INSTRUCTIONS, MAGIC_UNIT, PROJECT, PROJECT_VISIBLE, VISIBLE, WORKTREE, magicPromptState, type PromptFixtureState } from "../../src/ui/magic-prompts-page.states";
import { Toaster } from "../../src/ui/sonner";
import { definitions } from "./magic-prompts-page.definitions";
import { probe } from "../probe";

type Prompt = Parameters<MagicPromptApi["getMagicPromptDefinition"]>[0];
const defs = new Map(definitions.map((definition) => [definition.id, definition]));
const definition = (id: Prompt) => {
  const item = defs.get(id);
  if (!item) throw new Error(`No fixture template for ${id}`);
  return item;
};

function fixtureApi(state: PromptFixtureState, releaseRead: (release: () => void) => void, releaseWrite: (release: () => void) => void): MagicPromptApi {
  const global = new Map(state.overrides ? [[VISIBLE, GLOBAL_VISIBLE], [INSTRUCTIONS, GLOBAL_INSTRUCTIONS]] : []);
  const projects = new Map([[PROJECT.id, new Map(state.projectOverrides ? [[VISIBLE, PROJECT_VISIBLE]] : [])], [WORKTREE.id, new Map<string, string>()]]);
  let globalReads = 0;
  let projectReads = 0;
  const readProject = (id: string) => projects.get(id) ?? new Map<string, string>();
  const view = (id: string): Awaited<ReturnType<MagicPromptApi["fetchMagicPromptScopes"]>> => {
    const project = id === WORKTREE.id ? WORKTREE : PROJECT;
    return {
      project: { id, path: project.path, file: ".openchamber/magic-prompts.json" },
      scopes: {
        global: state.badGlobal ? { status: "invalid", reason: "Unexpected global token" } : { status: "ok", overrides: new Map(global) },
        project: state.badProject && projectReads <= 1 ? { status: "invalid", reason: "Unexpected token" } : { status: "ok", overrides: new Map(readProject(id)) },
      },
    };
  };
  const record = () => ({ version: 1, overrides: Object.fromEntries(global) });
  const mutate = async (scope: string, values: Map<string, string>, id?: Prompt, text?: string) => {
    probe(`write:${scope}:${id ?? "all"}:${text ?? "reset"}`)();
    if (state.failWrite) throw new Error("Write denied by fixture");
    if (state.holdWrite) await new Promise<void>(releaseWrite);
    if (!id) values.clear();
    else if (text === undefined) values.delete(id);
    else values.set(id, text);
  };
  return {
    fetchMagicPromptOverrides: async () => {
      probe("read:global")();
      const captured = record().overrides;
      globalReads += 1;
      if (state.pendingRead) await new Promise<void>(() => undefined);
      if (state.holdRefresh && globalReads === 2) await new Promise<void>(releaseRead);
      if (state.badGlobal) throw new Error("Global magic prompts cannot be read");
      return captured;
    },
    fetchMagicPromptScopes: async (id) => { probe(`read:project:${id}`)(); projectReads += 1; return view(id); },
    getDefaultMagicPromptTemplate: (id) => definition(id).template,
    getMagicPromptDefinition: definition,
    resolveMagicPromptTemplate: (layers, id) => {
      const project = layers.project?.get(id);
      if (project !== undefined) return { source: "project", template: project };
      const global = layers.global.get(id);
      return global === undefined ? { source: "builtin", template: definition(id).template } : { source: "global", template: global };
    },
    saveMagicPromptOverride: async (id, text) => { await mutate("global", global, id, text); return record(); },
    resetMagicPromptOverride: async (id) => { await mutate("global", global, id); return record(); },
    resetAllMagicPromptOverrides: async () => { await mutate("global", global); return record(); },
    saveScopedMagicPromptOverride: async ({ projectId }, id, text) => { await mutate(`project:${projectId}`, readProject(projectId), id, text); return view(projectId); },
    resetScopedMagicPromptOverride: async ({ projectId }, id) => { await mutate(`project:${projectId}`, readProject(projectId), id); return view(projectId); },
    resetAllScopedMagicPromptOverrides: async ({ projectId }) => { await mutate(`project:${projectId}`, readProject(projectId)); return view(projectId); },
  };
}

export function MagicPromptsPageFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = magicPromptState(String(host.params.unit ?? ""));
  const mounted = signal(!state.locale);
  const project = signal<ProjectEntry | null>(state.noProject ? null : PROJECT);
  const read = signal<(() => void) | null>(null);
  const write = signal<(() => void) | null>(null);
  const api = fixtureApi(state, (release) => read.set(() => release), (release) => write.set(() => release));
  if (state.locale) void showLocale(state.locale).then(() => mounted.set(true));
  return () => mounted() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 780, height: 760, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {state.holdRefresh || state.holdWrite ? (
        <View class="flex-row gap-1">
          <Button testID="magic-release-read" label="Release read" disabled={!read()} onPress={() => { read()?.(); read.set(null); }} />
          <Button testID="magic-release-write" label="Release write" disabled={!write()} onPress={() => { write()?.(); write.set(null); }} />
          <Button testID="magic-change-target" label="Select worktree" onPress={() => project.set(WORKTREE)} />
        </View>
      ) : null}
      <MagicPromptsPage testID={MAGIC_UNIT} api={api} selectedPromptId={state.group} project={project()} directory={project()?.path} projectTheme={getDefaultTheme(colorScheme() === "dark")} />
      <Toaster />
    </View>
  ) : <Text />;
}
