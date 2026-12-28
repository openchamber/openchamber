import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { modelVariantNames } from "@/lib/modelVariants";
import { reportSettingsSaveState } from "@/lib/persistence";
import type { RoutingCategory, RoutingConfig } from "@/lib/routing/routingApi";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { AgentSelector } from "./commands-agent-selector";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { JevAccessNote } from "./jev-access-note";
import { ModelSelector } from "./model-selector";
import {
  SETTINGS_DESCRIPTION_CLASS,
  SETTINGS_HELPER_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
  SettingsTwoColumn,
} from "./settings-section";
import { SettingsPageLayout } from "./settings-page-layout";
import { Switch } from "./switch";
import { Textarea } from "./textarea";

const SAVE_DEBOUNCE_MS = 500;
const DESCRIPTION = SETTINGS_DESCRIPTION_CLASS;
const HELPER = SETTINGS_HELPER_CLASS;

type Builtin = { id: string; name: string; description: string };

export type RoutingAccess = {
  available: boolean;
  autoReady: boolean;
  config: RoutingConfig | null;
  builtins: readonly Builtin[];
  loaded: boolean;
  loadError: string | null;
  load: () => Promise<void> | void;
  saveConfig: (config: RoutingConfig) => Promise<void>;
};

export type RoutingPageProps = {
  routing?: RoutingAccess;
  defaultFallback?: RoutingConfig["fallback"];
  jevAccess?: Omit<Parameters<typeof JevAccessNote>[0], "available">;
  testID?: string;
};

const NO_ROUTING: RoutingAccess = {
  available: false,
  autoReady: false,
  config: null,
  builtins: [],
  loaded: false,
  loadError: null,
  load: () => undefined,
  saveConfig: async () => undefined,
};

const isStoredFormOf = (server: RoutingConfig, draft: RoutingConfig): boolean => {
  const trimmed = (config: RoutingConfig) => JSON.stringify({
    ...config,
    categories: config.categories.map((category) => ({ ...category, name: category.name.trim(), description: category.description.trim() })),
  });
  return trimmed(server) === trimmed(draft);
};

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);

const knownVariant = (value: string | null | undefined, variants: string[]): string | null => (
  value && (variants.length === 0 || variants.includes(value)) ? value : null
);

const NAME_MAX = 60;
const DESCRIPTION_MAX = 2000;
const limited = (value: string, length: number) => value.slice(0, length).replace(/[\uD800-\uDBFF]$/, "");

function CategoryRow(props: {
  category: RoutingCategory;
  expanded: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<RoutingCategory>) => void;
  onReset: (() => void) | null;
  onRemove: () => void;
  divider: boolean;
  testID?: string;
}) {
  const providers = select(useConfigStore, (state) => state.providers);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const category = () => props.category;
  const model = () => category().model;
  const providerId = computed(() => model()?.providerID ?? "");
  const modelId = computed(() => model()?.modelID ?? "");
  const variant = computed(() => category().variant);
  const variants = () => {
    const selected = model();
    return selected
      ? modelVariantNames(providers().find((entry) => entry.id === selected.providerID)?.models.find((entry) => entry.id === selected.modelID))
      : [];
  };
  const summary = computed(() => {
    const selected = model();
    const shownVariant = knownVariant(category().variant, variants());
    const modelLabel = selected ? `${selected.modelID}${shownVariant ? ` / ${shownVariant}` : ""}` : t("settings.routing.model.useFallback");
    return [modelLabel, category().agent].filter(Boolean).join(" · ");
  });
  const name = () => category().name || category().id;
  return (
    <View testID={props.testID} class={cx("py-1", props.divider && "border-b border-edge-muted", !category().enabled && "opacity-60")}>
      <View class="flex-row items-center gap-2">
        <View
          testID={part("toggle")}
          role="button"
          focusable
          accessibilityLabel={`${name()} ${summary()}`}
          accessibilityState={{ expanded: props.expanded }}
          onPress={props.onToggle}
          class={`min-w-0 max-[1025px]:pointer-coarse:min-h-9 flex-1 flex-row items-center gap-2 rounded-md px-1 py-1.5 hover:bg-interactive-hover/50 ${FOCUS_FILL}`}
        >
          <Icon name={props.expanded ? "arrow-down-s" : "arrow-right-s"} class="size-4 shrink-0 text-muted-foreground" />
          <Text testID={part("title")} class="truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{name()}</Text>
          <Text testID={part("summary")} class={cx(HELPER, "truncate text-start")}>{summary()}</Text>
        </View>
        <Switch
          testID={part("enabled")}
          checked={category().enabled}
          onChange={(checked: boolean) => props.onChange({ enabled: checked })}
          label={t("settings.routing.category.enabledAria", { name: category().name })}
        />
      </View>
      <If when={props.expanded}>
        <View testID={part("details")} class="gap-4 px-1 pb-4 pt-2">
          <SettingsTwoColumn>
            <SettingsStackedField label={t("settings.routing.category.name")} controlClass="max-w-none">
              <Input
                testID={part("name")}
                value={category().name}
                maxLength={NAME_MAX}
                onChange={(value) => props.onChange({ name: limited(value, NAME_MAX) })}
                label={t("settings.routing.category.name")}
                class="h-8 w-full rounded-md px-3"
              />
            </SettingsStackedField>
            <SettingsStackedField label={t("settings.routing.category.agent")} info={t("settings.routing.category.agentInfo")} controlClass="max-w-none">
              <AgentSelector
                testID={part("agent")}
                agentName={category().agent ?? ""}
                onChange={(agentName: string) => props.onChange({ agent: agentName || null })}
                filter={(agent: { mode?: string }) => isPrimaryMode(agent.mode)}
              />
            </SettingsStackedField>
            <SettingsStackedField label={t("settings.routing.category.model")} info={t("settings.routing.category.modelInfo")} controlClass="max-w-none">
              <ModelSelector
                testID={part("model")}
                providerId={providerId()}
                modelId={modelId()}
                onChange={(providerID: string, modelID: string) => props.onChange({ model: providerID && modelID ? { providerID, modelID } : null, variant: null })}
                variant={variant()}
                onVariantChange={(variant: string | undefined) => props.onChange({ variant: variant ?? null })}
                placeholder={t("settings.routing.model.useFallback")}
              />
            </SettingsStackedField>
          </SettingsTwoColumn>
          <SettingsStackedField
            label={t("settings.routing.category.description")}
            info={t("settings.routing.category.descriptionInfo")}
            controlClass="max-w-none"
          >
            <Textarea
              testID={part("description")}
              value={category().description}
              maxLength={DESCRIPTION_MAX}
              onChange={(value) => props.onChange({ description: limited(value, DESCRIPTION_MAX) })}
              accessibilityLabel={t("settings.routing.category.description")}
              resizeLabel={t("textarea.resizeHandleAria")}
              class="min-h-[6.875rem] w-full"
            />
          </SettingsStackedField>
          <View class="flex-row flex-wrap items-center gap-2">
            <If when={props.onReset}>
              <Button testID={part("reset")} size="sm" variant="outline" onPress={() => props.onReset?.()} label={t("settings.routing.category.reset")} />
            </If>
            <Button testID={part("remove")} size="sm" variant="ghost" onPress={props.onRemove} label={t("settings.routing.category.remove")} />
          </View>
        </View>
      </If>
    </View>
  );
}

export function RoutingPage(props: RoutingPageProps) {
  const routing = () => props.routing ?? NO_ROUTING;
  const serverConfig = computed(() => routing().config);
  const load = computed(() => routing().load);
  const draft = signal<RoutingConfig | null>(routing().config);
  const newCategoryName = signal("");
  const expandedId = signal<string | null>(null);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  let pending: { config: RoutingConfig; isCurrentRuntime: () => boolean; save: RoutingAccess["saveConfig"] } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saveChain: Promise<void> = Promise.resolve();
  let savesInFlight = 0;
  let prefilled = false;

  effect(() => {
    const run = load();
    untracked(() => void run());
  });

  effect(() => {
    const server = serverConfig();
    if (pending || savesInFlight > 0) return;
    const current = untracked(() => draft());
    draft.set(current && server && isStoredFormOf(server, current) ? current : server);
  });

  const flush = () => {
    const next = pending;
    if (!next) return saveChain;
    pending = null;
    if (!next.isCurrentRuntime()) return saveChain;
    savesInFlight += 1;
    reportSettingsSaveState("saving");
    const run = saveChain.then(async () => {
      try {
        if (!next.isCurrentRuntime()) {
          reportSettingsSaveState("saved");
          return;
        }
        await next.save(next.config);
        reportSettingsSaveState("saved");
      } catch {
        reportSettingsSaveState("error");
      } finally {
        savesInFlight -= 1;
      }
    });
    saveChain = run;
    return run;
  };

  cleanup(() => {
    if (timer) clearTimeout(timer);
    void flush();
  });

  const update = (mutate: (config: RoutingConfig) => RoutingConfig) => {
    const current = draft();
    if (!current) return;
    const next = mutate(current);
    pending = { config: next, isCurrentRuntime: captureRuntimeInstance(), save: routing().saveConfig };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, SAVE_DEBOUNCE_MS);
    draft.set(next);
  };

  effect(() => {
    const { loaded, config } = routing();
    const fallback = props.defaultFallback;
    if (prefilled || !loaded || !config) return;
    if (config.fallback) {
      prefilled = true;
      return;
    }
    if (!fallback) return;
    prefilled = true;
    untracked(() => update((current) => (current.fallback ? current : { ...current, fallback })));
  });

  const chooseFallback = (providerID: string, modelID: string) => {
    prefilled = true;
    update((config) => ({ ...config, fallback: providerID && modelID ? { model: { providerID, modelID }, variant: null } : null }));
  };

  const updateCategory = (id: string, patch: Partial<RoutingCategory>) => {
    update((config) => ({ ...config, categories: config.categories.map((category) => (category.id === id ? { ...category, ...patch } : category)) }));
  };

  const addCategory = () => {
    const name = newCategoryName().trim();
    const current = draft();
    if (!name || !current) return;
    const base = slugify(name) || `category-${Date.now()}`;
    let id = base;
    let counter = 2;
    while (current.categories.some((category) => category.id === id)) id = `${base}-${counter++}`;
    update((config) => ({
      ...config,
      categories: [...config.categories, { id, builtin: false, enabled: true, name, description: "", model: null, variant: null, agent: null }],
    }));
    newCategoryName.set("");
    expandedId.set(id);
  };

  const builtinOf = (id: string) => routing().builtins.find((entry) => entry.id === id);

  const resetCategory = (id: string) => {
    const builtin = builtinOf(id);
    if (!builtin) return;
    updateCategory(id, { name: builtin.name, description: builtin.description, model: null, variant: null, agent: null, enabled: true });
  };

  const restoreCategory = (id: string) => {
    const builtin = builtinOf(id);
    if (!builtin) return;
    update((config) => ({
      ...config,
      categories: [...config.categories, { id, builtin: true, enabled: true, name: builtin.name, description: builtin.description, model: null, variant: null, agent: null }],
    }));
  };

  const removeCategory = (id: string) => {
    update((config) => ({ ...config, categories: config.categories.filter((category) => category.id !== id) }));
  };

  const shown = computed(() => (routing().loaded ? draft() : null));
  const available = computed(() => routing().available);
  const fallbackProvider = computed(() => draft()?.fallback?.model.providerID ?? "");
  const fallbackModel = computed(() => draft()?.fallback?.model.modelID ?? "");
  const fallbackVariant = computed(() => draft()?.fallback?.variant ?? undefined);
  const removedBuiltins = computed(() => routing().builtins.filter((builtin) => !draft()?.categories.some((category) => category.id === builtin.id)));
  const readinessText = () => {
    const current = draft();
    if (!current?.enabled) return t("settings.routing.status.disabled");
    if (!current.fallback) return t("settings.routing.status.noFallback");
    if (current.categories.filter((category) => category.enabled).length < 2) return t("settings.routing.status.tooFewCategories");
    return routing().autoReady ? t("settings.routing.status.ready") : t("settings.routing.status.notReady");
  };

  return (
    <SettingsPageLayout testID={props.testID} title={t("settings.page.routing.title")} namedBySidebar showSaveStatus>
      <If when={routing().loadError}>
        {(error) => <Text testID={part("load-error")} class={DESCRIPTION}>{t("settings.routing.loadError", { error: error() })}</Text>}
      </If>
      <If when={shown() && !routing().available}>
        <Text testID={part("unavailable")} class={DESCRIPTION}>{t("settings.routing.unavailable")}</Text>
      </If>
      <If when={routing().available ? shown() : null}>
        {(current) => (
          <>
            <SettingsSection title={t("settings.routing.auto.title")}>
              <View class="gap-4">
                <JevAccessNote {...props.jevAccess} available={available()} />
                <View class="gap-1.5">
                  <SettingsCheckboxRow
                    testID={part("enabled")}
                    settingsItem="routing.enabled"
                    checked={current().enabled}
                    onChange={(checked: boolean) => update((config) => ({ ...config, enabled: checked }))}
                    label={t("settings.routing.auto.enable")}
                    ariaLabel={t("settings.routing.auto.enable")}
                    info={t("settings.routing.auto.enableInfo")}
                  />
                  <If when={current().preserveCache !== undefined}>
                    <SettingsCheckboxRow
                      testID={part("preserve-cache")}
                      settingsItem="routing.preserve-cache"
                      checked={current().preserveCache === true}
                      onChange={(checked: boolean) => update((config) => ({ ...config, preserveCache: checked }))}
                      label={t("settings.routing.auto.preserveCache")}
                      ariaLabel={t("settings.routing.auto.preserveCache")}
                      info={t("settings.routing.auto.preserveCacheInfo")}
                    />
                  </If>
                </View>
                <Text testID={part("readiness")} class={HELPER}>{readinessText()}</Text>
                <SettingsFieldRow settingsItem="routing.fallback-model" label={t("settings.routing.auto.fallbackModel")} info={t("settings.routing.auto.fallbackModelInfo")}>
                  <ModelSelector
                    testID={part("fallback")}
                    providerId={fallbackProvider()}
                    modelId={fallbackModel()}
                    onChange={chooseFallback}
                    variant={fallbackVariant()}
                    onVariantChange={(variant: string | undefined) => update((config) => (config.fallback ? { ...config, fallback: { ...config.fallback, variant: variant ?? null } } : config))}
                    placeholder={t("settings.routing.model.placeholder")}
                  />
                </SettingsFieldRow>
              </View>
            </SettingsSection>

            <SettingsSection title={t("settings.routing.categories.title")}>
              <View class="gap-4">
                <Text class={HELPER}>{t("settings.routing.categories.description")}</Text>
                <View testID={part("categories")} class="border-y border-edge-muted">
                  <Each of={current().categories} key={(category) => category.id}>
                    {(category, index) => (
                      <CategoryRow
                        testID={part(`category-${index()}`)}
                        category={category()}
                        divider={index() < current().categories.length - 1}
                        expanded={expandedId() === category().id}
                        onToggle={() => expandedId.set(expandedId() === category().id ? null : category().id)}
                        onChange={(patch) => updateCategory(category().id, patch)}
                        onReset={category().builtin ? () => resetCategory(category().id) : null}
                        onRemove={() => removeCategory(category().id)}
                      />
                    )}
                  </Each>
                </View>
                <If when={removedBuiltins().length > 0}>
                  <View class="flex-row flex-wrap items-center gap-2">
                    <Each of={removedBuiltins()} key={(builtin) => builtin.id}>
                      {(builtin, index) => (
                        <Button
                          testID={part(`restore-${index()}`)}
                          size="sm"
                          variant="outline"
                          onPress={() => restoreCategory(builtin().id)}
                          label={t("settings.routing.category.restore", { name: builtin().name })}
                        />
                      )}
                    </Each>
                  </View>
                </If>
                <SettingsFieldRow label={t("settings.routing.categories.addLabel")} settingsItem="routing.add-category">
                  <View class="w-full min-w-0 flex-row items-center gap-2">
                    {/* React's input is 226 pt in this fit-content row. The shared NSH field sizes its
                        wrapper, which carries the 12 pt side padding, and would otherwise shrink to the
                        "Name" placeholder; below @xl it keeps the base full width of the stacked row. */}
                    <Input
                      testID={part("new-category")}
                      value={newCategoryName()}
                      maxLength={NAME_MAX}
                      onChange={(value) => newCategoryName.set(limited(value, NAME_MAX))}
                      onSubmit={addCategory}
                      placeholder={t("settings.routing.categories.addPlaceholder")}
                      label={t("settings.routing.categories.addLabel")}
                      class="h-8 min-w-0 flex-1 rounded-md px-3 @xl:w-[14.125rem] @xl:flex-none max-[1025px]:pointer-coarse:min-h-9 @xl:max-[1025px]:pointer-coarse:w-[255px]"
                    />
                    <Button
                      testID={part("add-category")}
                      size="sm"
                      variant="outline"
                      onPress={addCategory}
                      disabled={newCategoryName().trim().length === 0}
                      label={t("settings.routing.categories.add")}
                    />
                  </View>
                </SettingsFieldRow>
              </View>
            </SettingsSection>
          </>
        )}
      </If>
    </SettingsPageLayout>
  );
}
