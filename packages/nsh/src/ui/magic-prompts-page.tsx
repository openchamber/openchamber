import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import type { ProjectEntry } from "@/lib/api/types";
import type * as MagicPrompts from "@/lib/magicPrompts";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { Theme } from "@/types/theme";

import { touchType } from "../host/touch-type";
import { t, translate, type I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { waitingBlink } from "./clock";
import { textDirection } from "./composer-context-model";
import { ProjectLabel } from "./draft-target-selectors";
import { settingsAnchor } from "./settings-anchors";
import { SettingsInfoHint } from "./settings-info-hint";
import { scaled } from "./root-size";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsChipGroup, SettingsSection, SettingsStackedField } from "./settings-section";
import { Textarea } from "./textarea";
import { toast } from "./toast";

type MagicPromptId = MagicPrompts.MagicPromptId;
type MagicPromptScopesView = MagicPrompts.MagicPromptScopesView;

export type MagicPromptApi = Pick<typeof MagicPrompts,
  | "fetchMagicPromptOverrides"
  | "fetchMagicPromptScopes"
  | "getDefaultMagicPromptTemplate"
  | "getMagicPromptDefinition"
  | "resetAllMagicPromptOverrides"
  | "resetAllScopedMagicPromptOverrides"
  | "resetMagicPromptOverride"
  | "resetScopedMagicPromptOverride"
  | "resolveMagicPromptTemplate"
  | "saveMagicPromptOverride"
  | "saveScopedMagicPromptOverride"
>;

export type MagicPromptsPageProps = {
  api?: MagicPromptApi;
  selectedPromptId?: string;
  directory?: string | null;
  project?: ProjectEntry | null;
  projectTheme?: Theme;
  testID?: string;
};

type PromptBlock = {
  id: MagicPromptId;
  titleKey: I18nKey;
};

type PromptPageConfig = {
  titleKey: I18nKey;
  descriptionKey: I18nKey;
  blocks: PromptBlock[];
};

const PROMPT_PAGE_MAP = new Map<string, PromptPageConfig>(Object.entries({
  "git.commit.generate": {
    titleKey: "settings.magicPrompts.page.group.gitCommitGenerate.title",
    descriptionKey: "settings.magicPrompts.page.group.gitCommitGenerate.description",
    blocks: [
      { id: "git.commit.generate.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "git.commit.generate.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "git.pr.generate": {
    titleKey: "settings.magicPrompts.page.group.gitPrGenerate.title",
    descriptionKey: "settings.magicPrompts.page.group.gitPrGenerate.description",
    blocks: [
      { id: "git.pr.generate.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "git.pr.generate.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "walkthrough": {
    titleKey: "settings.magicPrompts.page.group.walkthrough.title",
    descriptionKey: "settings.magicPrompts.page.group.walkthrough.description",
    blocks: [
      { id: "walkthrough.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "git.conflict.resolve": {
    titleKey: "settings.magicPrompts.page.group.gitConflictResolve.title",
    descriptionKey: "settings.magicPrompts.page.group.gitConflictResolve.description",
    blocks: [
      { id: "git.conflict.resolve.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "git.conflict.resolve.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "git.integrate.cherrypick.resolve": {
    titleKey: "settings.magicPrompts.page.group.gitCherrypickConflictResolve.title",
    descriptionKey: "settings.magicPrompts.page.group.gitCherrypickConflictResolve.description",
    blocks: [
      { id: "git.integrate.cherrypick.resolve.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "git.integrate.cherrypick.resolve.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "plan.improve": {
    titleKey: "settings.magicPrompts.page.group.planImprove.title",
    descriptionKey: "settings.magicPrompts.page.group.planImprove.description",
    blocks: [
      { id: "plan.improve.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "plan.improve.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "plan.todo": {
    titleKey: "settings.magicPrompts.page.group.planTodo.title",
    descriptionKey: "settings.magicPrompts.page.group.planTodo.description",
    blocks: [
      { id: "plan.todo.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "plan.todo.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "plan.implement": {
    titleKey: "settings.magicPrompts.page.group.planImplement.title",
    descriptionKey: "settings.magicPrompts.page.group.planImplement.description",
    blocks: [
      { id: "plan.implement.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "plan.implement.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.summary": {
    titleKey: "settings.magicPrompts.page.group.sessionSummary.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionSummary.description",
    blocks: [
      { id: "session.summary.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.summary.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.review": {
    titleKey: "settings.magicPrompts.page.group.sessionWorkspaceReview.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionWorkspaceReview.description",
    blocks: [
      { id: "session.review.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.review.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.plan": {
    titleKey: "settings.magicPrompts.page.group.sessionFeaturePlan.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionFeaturePlan.description",
    blocks: [
      { id: "session.plan.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.plan.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.craftGoal": {
    titleKey: "settings.magicPrompts.page.group.sessionCraftGoal.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionCraftGoal.description",
    blocks: [
      { id: "session.craftGoal.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.craftGoal.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.catchup": {
    titleKey: "settings.magicPrompts.page.group.sessionCatchUp.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionCatchUp.description",
    blocks: [
      { id: "session.catchup.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.catchup.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.debug": {
    titleKey: "settings.magicPrompts.page.group.sessionDebug.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionDebug.description",
    blocks: [
      { id: "session.debug.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.debug.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.weigh": {
    titleKey: "settings.magicPrompts.page.group.sessionWeigh.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionWeigh.description",
    blocks: [
      { id: "session.weigh.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.weigh.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.explore": {
    titleKey: "settings.magicPrompts.page.group.sessionExplore.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionExplore.description",
    blocks: [
      { id: "session.explore.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.explore.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "session.fusion": {
    titleKey: "settings.magicPrompts.page.group.sessionFusion.title",
    descriptionKey: "settings.magicPrompts.page.group.sessionFusion.description",
    blocks: [
      { id: "session.fusion.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "session.fusion.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
      { id: "session.fusion.codeInstructions", titleKey: "settings.magicPrompts.page.block.codeFusionInstructions" },
    ],
  },
  "memory.tidy": {
    titleKey: "settings.magicPrompts.page.group.memoryTidy.title",
    descriptionKey: "settings.magicPrompts.page.group.memoryTidy.description",
    blocks: [
      { id: "memory.tidy.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "memory.tidy.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
  "memory.toDocs": {
    titleKey: "settings.magicPrompts.page.group.memoryToDocs.title",
    descriptionKey: "settings.magicPrompts.page.group.memoryToDocs.description",
    blocks: [
      { id: "memory.toDocs.visible", titleKey: "settings.magicPrompts.page.block.visiblePrompt" },
      { id: "memory.toDocs.instructions", titleKey: "settings.magicPrompts.page.block.instructions" },
    ],
  },
} satisfies { [page: string]: PromptPageConfig }));

const isVisiblePromptId = (id: MagicPromptId): boolean => id.endsWith(".visible");

type Scope = "global" | "project";
type Overrides = ReadonlyMap<string, string>;

export type EditorContext = { directory: string | null } & (
  | { key: string; runtimeKey: string; scope: "global" }
  | { key: string; runtimeKey: string; scope: "project"; projectId: string });

type ContextData =
  | { scope: "global"; global: Overrides }
  | { scope: "project"; view: MagicPromptScopesView };

type ContextLoad =
  | { status: "loading" }
  | { status: "failed"; reason: string }
  | { status: "ready"; data: ContextData };

const LOADING: ContextLoad = { status: "loading" };

type Editable =
  | { kind: "editable"; scopeOverrides: Overrides; layers: { project: Overrides | null; global: Overrides } }
  | { kind: "blocked"; error: "projectInvalid" | "globalInvalid"; reason: string; path: string };

type ContextWrite =
  | { kind: "save" | "reset"; id: MagicPromptId }
  | { kind: "resetAll" };

type PerPrompt<V> = ReadonlyMap<string, ReadonlyMap<MagicPromptId, V>>;

const toOverrides = (record: Awaited<ReturnType<MagicPromptApi["fetchMagicPromptOverrides"]>>): Overrides => new Map(Object.entries(record));

const withEntry = <V,>(map: ReadonlyMap<string, V>, key: string, value: V): ReadonlyMap<string, V> => {
  const next = new Map(map);
  next.set(key, value);
  return next;
};

const withPromptValue = <V,>(map: PerPrompt<V>, contextKey: string, id: MagicPromptId, value: V | undefined): PerPrompt<V> => {
  const inner = new Map(map.get(contextKey));
  if (value === undefined) inner.delete(id);
  else inner.set(id, value);
  const next = new Map(map);
  if (inner.size === 0) next.delete(contextKey);
  else next.set(contextKey, inner);
  return next;
};

const editableOf = (data: ContextData): Editable => {
  if (data.scope === "global") {
    return { kind: "editable", scopeOverrides: data.global, layers: { project: null, global: data.global } };
  }
  const { project, global } = data.view.scopes;
  const path = `${data.view.project.path}/${data.view.project.file}`;
  if (project.status === "invalid") {
    return { kind: "blocked", error: "projectInvalid", reason: project.reason, path };
  }
  if (global.status === "invalid") {
    return { kind: "blocked", error: "globalInvalid", reason: global.reason, path };
  }
  return { kind: "editable", scopeOverrides: project.overrides, layers: { project: project.overrides, global: global.overrides } };
};

const readContext = async (api: MagicPromptApi, context: EditorContext): Promise<ContextData> => (
  context.scope === "project"
    ? { scope: "project", view: await api.fetchMagicPromptScopes(context.projectId, context.directory) }
    : { scope: "global", global: toOverrides(await api.fetchMagicPromptOverrides(context.directory)) }
);

const saveInContext = async (api: MagicPromptApi, context: EditorContext, id: MagicPromptId, text: string): Promise<ContextData> => {
  if (context.scope === "project") {
    return { scope: "project", view: await api.saveScopedMagicPromptOverride(context, id, text, context.runtimeKey) };
  }
  const payload = text === api.getDefaultMagicPromptTemplate(id)
    ? await api.resetMagicPromptOverride(id, context.runtimeKey, context.directory)
    : await api.saveMagicPromptOverride(id, text, context.runtimeKey, context.directory);
  return { scope: "global", global: toOverrides(payload.overrides) };
};

const resetInContext = async (api: MagicPromptApi, context: EditorContext, id: MagicPromptId): Promise<ContextData> => (
  context.scope === "project"
    ? { scope: "project", view: await api.resetScopedMagicPromptOverride(context, id, context.runtimeKey) }
    : { scope: "global", global: toOverrides((await api.resetMagicPromptOverride(id, context.runtimeKey, context.directory)).overrides) }
);

const resetAllInContext = async (api: MagicPromptApi, context: EditorContext): Promise<ContextData> => (
  context.scope === "project"
    ? { scope: "project", view: await api.resetAllScopedMagicPromptOverrides(context, context.runtimeKey) }
    : { scope: "global", global: toOverrides((await api.resetAllMagicPromptOverrides(context.runtimeKey, context.directory)).overrides) }
);

const DEFAULT_PAGE = "git.commit.generate";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

type Failure = "settings.magicPrompts.page.toast.saveFailed" | "settings.magicPrompts.page.toast.resetFailed" | "settings.magicPrompts.page.toast.resetAllFailed";

const loads = signal<ReadonlyMap<string, ContextLoad>>(new Map());

export function MagicPromptsPage(props: MagicPromptsPageProps) {
  const scope = signal<Scope>("global");
  const drafts = signal<PerPrompt<string>>(new Map());
  const writes = signal<ReadonlyMap<string, ContextWrite>>(new Map());
  const counters = new Map<string, { read: number; mutations: number }>();
  let mounted = true;
  cleanup(() => { mounted = false; });

  const context = computed<EditorContext | null>(() => {
    const runtimeKey = getRuntimeKey();
    const directory = props.directory ?? null;
    if (scope() === "global") return { key: JSON.stringify([runtimeKey, directory, "global"]), directory, runtimeKey, scope: "global" };
    const projectId = props.project?.id;
    return projectId ? { key: JSON.stringify([runtimeKey, directory, "project", projectId]), directory, runtimeKey, scope: "project", projectId } : null;
  });
  const countersOf = (key: string) => {
    const existing = counters.get(key);
    if (existing) return existing;
    const next = { read: 0, mutations: 0 };
    counters.set(key, next);
    return next;
  };
  const isLive = (target: EditorContext) => mounted && getRuntimeKey() === target.runtimeKey;
  const load = async (target: EditorContext, api: MagicPromptApi) => {
    const count = countersOf(target.key);
    const read = ++count.read;
    const mutationsAtStart = count.mutations;
    const superseded = () => !isLive(target) || count.read !== read || count.mutations !== mutationsAtStart;
    if (loads().get(target.key)?.status !== "ready") loads.set(withEntry(loads(), target.key, LOADING));
    try {
      const data = await readContext(api, target);
      if (!superseded()) loads.set(withEntry(loads(), target.key, { status: "ready", data }));
    } catch (error) {
      if (!superseded()) loads.set(withEntry(loads(), target.key, { status: "failed", reason: error instanceof Error ? error.message : String(error) }));
    }
  };
  effect(() => {
    const active = context();
    const api = props.api;
    if (active && api) untracked(() => void load(active, api));
  });

  const setDraft = (target: EditorContext, id: MagicPromptId, value: string) => {
    if (drafts().get(target.key)?.get(id) !== value) drafts.set(withPromptValue(drafts(), target.key, id, value));
  };
  const clearDraft = (target: EditorContext, id: MagicPromptId, expected: string | undefined) => {
    if (drafts().get(target.key)?.get(id) === expected) drafts.set(withPromptValue(drafts(), target.key, id, undefined));
  };

  const runWrite = async (target: EditorContext, api: MagicPromptApi, write: ContextWrite, request: () => Promise<ContextData>, done: () => void, failure: Failure) => {
    if (writes().has(target.key) || !isLive(target)) return;
    writes.set(withEntry(writes(), target.key, write));
    countersOf(target.key).mutations += 1;
    try {
      const data = await request();
      if (!isLive(target)) return;
      loads.set(withEntry(loads(), target.key, { status: "ready", data }));
      done();
    } catch (error) {
      if (!isLive(target)) return;
      toast.error(t(failure), { description: error instanceof Error ? error.message : String(error) });
      void load(target, api);
    } finally {
      if (mounted) {
        const next = new Map(writes());
        next.delete(target.key);
        writes.set(next);
      }
    }
  };
  const save = (target: EditorContext, api: MagicPromptApi, id: MagicPromptId, value: string) => {
    if (isVisiblePromptId(id) && !value.trim()) {
      toast.error(t("settings.magicPrompts.page.toast.visiblePromptRequired"));
      return;
    }
    void runWrite(target, api, { kind: "save", id }, () => saveInContext(api, target, id, value), () => {
      clearDraft(target, id, value);
      toast.success(t("settings.magicPrompts.page.toast.saved"));
    }, "settings.magicPrompts.page.toast.saveFailed");
  };
  const reset = (target: EditorContext, api: MagicPromptApi, id: MagicPromptId) => {
    const draft = drafts().get(target.key)?.get(id);
    void runWrite(target, api, { kind: "reset", id }, () => resetInContext(api, target, id), () => {
      clearDraft(target, id, draft);
      toast.success(t(target.scope === "project" ? "settings.magicPrompts.page.toast.projectOverrideRemoved" : "settings.magicPrompts.page.toast.resetSuccess"));
    }, "settings.magicPrompts.page.toast.resetFailed");
  };
  const resetAll = (target: EditorContext, api: MagicPromptApi) => {
    const prior = drafts().get(target.key);
    void runWrite(target, api, { kind: "resetAll" }, () => resetAllInContext(api, target), () => {
      for (const [id, value] of prior ?? []) clearDraft(target, id, value);
      toast.success(t(target.scope === "project" ? "settings.magicPrompts.page.toast.projectOverridesRemoved" : "settings.magicPrompts.page.toast.resetAllSuccess"));
    }, "settings.magicPrompts.page.toast.resetAllFailed");
  };

  const page = () => PROMPT_PAGE_MAP.get(props.selectedPromptId ?? DEFAULT_PAGE) ?? PROMPT_PAGE_MAP.get(DEFAULT_PAGE);
  const current = () => { const active = context(); return active ? loads().get(active.key) ?? LOADING : null; };
  const editable = () => { const load = current(); return load?.status === "ready" ? editableOf(load.data) : null; };
  const writing = () => { const active = context(); return active ? writes().get(active.key) : undefined; };
  const blink = waitingBlink(() => current()?.status === "loading");
  const path = () => {
    const load = current();
    if (load?.status === "ready" && load.data.scope === "project") return `${load.data.view.project.path}/${load.data.view.project.file}`;
    return props.project?.path ?? "";
  };
  const id = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;

  const hint = () => {
    const project = props.project;
    if (!project) return t("settings.magicPrompts.page.scope.noProject");
    if (scope() === "global") return t("settings.magicPrompts.page.scope.globalHint");
    return (
      <View class="min-w-0 flex-row items-center gap-1.5" tooltip={<Text>{path()}</Text>}>
        <View class="min-w-0 shrink-0 text-foreground">
          {props.projectTheme ? <ProjectLabel project={project} theme={props.projectTheme} /> : <Text>{project.label ?? project.path}</Text>}
        </View>
        <Text accessibilityElementsHidden>·</Text>
        <Text class="shrink-0">{t("settings.magicPrompts.page.scope.savedInLabel")}</Text>
        <Text class="min-w-0 truncate" style={{ direction: "ltr" }}>{path()}</Text>
      </View>
    );
  };
  const errorView = (target: EditorContext, api: MagicPromptApi, message: string, file?: string) => (
    <View testID={id("error")} role="alert" class="flex-row flex-wrap items-center justify-between gap-3 rounded-lg bg-status-error-background px-4 py-3">
      <View class={`${META} min-w-0 flex-1 basis-64 gap-1 text-status-error`}>
        <Text style={{ direction: textDirection(message) }}>{message}</Text>
        {file ? <Text class="break-all" style={{ direction: "ltr" }}>{file}</Text> : null}
      </View>
      <Button testID={id("retry")} variant="outline" size="sm" label={t("settings.magicPrompts.page.actions.retry")} onPress={() => void load(target, api)} />
    </View>
  );

  const blockView = (target: EditorContext, api: MagicPromptApi, block: PromptBlock) => {
    const definition = api.getMagicPromptDefinition(block.id);
    const visible = isVisiblePromptId(block.id);
    const state = computed<Extract<Editable, { kind: "editable" }> | null>((previous) => {
      const load = loads().get(target.key);
      const next = load?.status === "ready" ? editableOf(load.data) : null;
      return next?.kind === "editable" ? next : previous ?? null;
    });
    const resolved = computed(() => api.resolveMagicPromptTemplate(state()?.layers ?? { project: null, global: new Map() }, block.id));
    const draft = () => drafts().get(target.key)?.get(block.id) ?? resolved().template;
    const dirty = computed(() => draft() !== resolved().template);
    const invalid = computed(() => visible && !draft().trim());
    const write = computed(() => writes().get(target.key));
    const own = () => { const current = write(); return current && current.kind !== "resetAll" && current.id === block.id ? current.kind : null; };
    const status = () => dirty() ? "settings.magicPrompts.page.status.unsavedChanges"
      : resolved().source === "project" ? "settings.magicPrompts.page.status.usingProjectOverride"
        : resolved().source === "global" ? target.scope === "project" ? "settings.magicPrompts.page.status.inheritedFromGlobal" : "settings.magicPrompts.page.status.usingGlobalOverride"
          : "settings.magicPrompts.page.status.usingBuiltinDefault";
    return (
      <SettingsSection
        title={translate(block.titleKey)}
        info={definition.description}
        description={definition.placeholders?.length ? `${t("settings.magicPrompts.page.placeholdersLabel")} ${definition.placeholders.map((item) => `{{${item.key}}}`).join(", ")}` : undefined}
        settingsItem={visible ? "magic-prompts.visible-prompt" : "magic-prompts.instructions"}
        contentClass="gap-3"
      >
        <Textarea
          testID={id(block.id)}
          accessibilityLabel={translate(block.titleKey)}
          value={draft()}
          fieldMinHeight={touchType() ? undefined : 220}
          outerClass={`h-[${220 + scaled(30)}px] max-[1025px]:pointer-coarse:h-[86px]`}
          class="text-start font-mono text-sm leading-[20px] min-h-[220px] max-[1025px]:pointer-coarse:min-h-[56px]"
          onChange={(value) => setDraft(target, block.id, value)}
        />
        {invalid() ? <Text class={`${MICRO} text-status-error`}>{t("settings.magicPrompts.page.validation.visiblePromptRequired")}</Text> : null}
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <Text testID={id(`${block.id}-status`)} class={`${MICRO} text-muted-foreground`}>{t(status())}</Text>
          <View class="flex-row flex-wrap items-center gap-2">
            <Button testID={id(`${block.id}-reset`)} variant="outline" size="sm" disabled={!state()?.scopeOverrides.has(block.id) || Boolean(write())} onPress={() => reset(target, api, block.id)} label={t(own() === "reset" ? "settings.magicPrompts.page.actions.resetting" : target.scope === "project" ? "settings.magicPrompts.page.actions.removeProjectOverride" : "settings.magicPrompts.page.actions.resetToDefault")} />
            <Button testID={id(`${block.id}-save`)} size="sm" disabled={!dirty() || Boolean(write()) || invalid()} onPress={() => save(target, api, block.id, untracked(draft))} label={t(own() === "save" ? "settings.common.actions.saving" : "settings.magicPrompts.page.actions.save")} />
          </View>
        </View>
      </SettingsSection>
    );
  };
  const shown = computed(() => {
    const load = current();
    if (!context()) return null;
    if (!load || load.status === "loading" || !props.api) return "loading";
    return load.status === "failed" ? "failed" : editable()?.kind ?? null;
  });
  const editors = computed(() => page()?.blocks ?? []);
  const body = () => {
    const kind = shown();
    const active = context();
    const api = props.api;
    if (!active || kind === null) return null;
    if (kind === "loading" || !api) {
      return (
        <View testID={id("loading")} class="flex-row items-center gap-2 text-muted-foreground">
          <View class={`size-1.5 rounded-full bg-muted-foreground ${blink() ? "opacity-40" : ""}`} accessibilityLabel={t("settings.magicPrompts.page.loading.aria")} />
          <Text class="text-sm leading-[20px]">{t("settings.magicPrompts.page.loading.text")}</Text>
        </View>
      );
    }
    if (kind === "editable") return editors().map((block) => blockView(active, api, block));
    const load = current();
    if (load?.status === "failed") return errorView(active, api, t("settings.magicPrompts.page.error.loadFailed", { reason: load.reason }));
    const edit = editable();
    if (edit?.kind !== "blocked") return null;
    const message = edit.error === "projectInvalid" ? t("settings.magicPrompts.page.error.projectInvalid", { reason: edit.reason }) : t("settings.magicPrompts.page.error.globalInvalid", { reason: edit.reason });
    return errorView(active, api, message, edit.path);
  };
  const resetAnchor = settingsAnchor(() => "magic-prompts.reset-overrides");
  const canResetAll = computed(() => {
    const edit = editable();
    return Boolean(context()) && edit?.kind === "editable" && edit.scopeOverrides.size > 0 && !writing();
  });
  return () => {
    const config = page();
    if (!config) return null;
    return (
      <View testID={props.testID} class="min-h-0 flex-1">
        <SettingsPageLayout
          title={translate(config.titleKey)}
          titleAccessory={<SettingsInfoHint contentClassName="max-w-xs">{translate(config.descriptionKey)}</SettingsInfoHint>}
          headerEnd={(
            <Button
              ref={resetAnchor.ref}
              class={resetAnchor.highlightClass()}
              testID={id("reset-all")}
              variant="outline"
              size="sm"
              disabled={!canResetAll()}
              label={t(writing()?.kind === "resetAll" ? "settings.magicPrompts.page.actions.resetting" : scope() === "project" ? "settings.magicPrompts.page.actions.resetAllProjectOverrides" : "settings.magicPrompts.page.actions.resetAllOverrides")}
              onPress={() => { const active = context(); if (active && props.api) resetAll(active, props.api); }}
            />
          )}
        >
          <SettingsSection>
            <SettingsStackedField label={t("settings.magicPrompts.page.scope.label")} info={t("settings.magicPrompts.page.scope.info")} description={hint()} descriptionPlacement="after" settingsItem="magic-prompts.scope">
              <SettingsChipGroup
                testID={id("scope")}
                accessibilityLabel={t("settings.magicPrompts.page.scope.label")}
                value={scope()}
                onChange={(value: Scope) => scope.set(value)}
                options={[
                  { value: "global", testID: id("scope-global"), label: t("settings.common.scope.global") },
                  { value: "project", testID: id("scope-project"), label: t("settings.common.scope.project"), disabled: !props.project && scope() !== "project" },
                ]}
              />
            </SettingsStackedField>
          </SettingsSection>
          {body()}
        </SettingsPageLayout>
      </View>
    );
  };
}
