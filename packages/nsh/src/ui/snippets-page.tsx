import { computed, effect, signal, Text, untracked, View } from "nsh";

import { normalizeSnippetNameInput, snippetNameProblem } from "@/lib/snippetNames";
import type { getSettingsSnippetsStore, SnippetDraft, SnippetScope } from "@/stores/useSnippetsStore";
import type { Snippet } from "@/types/snippet";

import { t } from "../lib/i18n";
import { track } from "../state/bind";
import type { ReadableStore } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsChipGroup, SettingsSection, SettingsStackedField } from "./settings-section";
import { SnippetAliasesField } from "./snippet-aliases-field";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type SnippetForm = {
  name: string;
  scope: SnippetScope;
  description: string;
  aliases: string[];
  content: string;
};

type SettingsSnippetsState = ReturnType<ReturnType<typeof getSettingsSnippetsStore>["getState"]>;
type SnippetSaveResult = Awaited<ReturnType<SettingsSnippetsState["updateSnippet"]>>;
type SnippetUpdates = Parameters<SettingsSnippetsState["updateSnippet"]>[1];

export type SnippetsPageState = Pick<SettingsSnippetsState,
  "selectedSnippetName" | "snippets" | "snippetDraft" | "editorDraft" | "setSnippetDraft"
  | "setSelectedSnippet" | "setHasUnsavedChanges" | "setEditorDraft" | "updateSnippet" | "createSnippet" | "previewSnippet"
>;
export type SnippetsPageStore = ReadableStore<SnippetsPageState>;
export type SnippetsPageProps = {
  store?: SnippetsPageStore;
  projectScopeAvailable?: boolean;
  testID?: string;
};

type ContentMode = "edit" | "preview";
type PreviewState = { status: "loading" } | { status: "ready"; text: string } | { status: "failed" };

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const UI_LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const sameForm = (a: SnippetForm, b: SnippetForm): boolean => (
  a.name === b.name
  && a.scope === b.scope
  && a.description === b.description
  && a.content === b.content
  && a.aliases.join("\n") === b.aliases.join("\n")
);

const draftKeys = new WeakMap<SnippetDraft, number>();
let lastDraftKey = 0;
const draftKey = (draft: SnippetDraft): number => {
  let key = draftKeys.get(draft);
  if (key === undefined) {
    lastDraftKey += 1;
    key = lastDraftKey;
    draftKeys.set(draft, key);
  }
  return key;
};

function EmptyState(props: { testID?: string }) {
  return (
    <View testID={props.testID} class="h-full items-center justify-center">
      <View class="items-center text-center text-muted-foreground">
        <Icon name="file-text" class="mb-3 size-12 opacity-50" />
        <Text class={UI_LABEL}>{t("settings.snippets.page.empty.title")}</Text>
        <Text class={cx("mt-1 opacity-75", META)}>{t("settings.snippets.page.empty.description")}</Text>
      </View>
    </View>
  );
}

function SnippetEditor(props: {
  store: SnippetsPageStore;
  snippet: Snippet | null;
  draft: SnippetDraft | null;
  initial: SnippetForm;
  projectScopeAvailable: boolean;
  testID?: string;
}) {
  const isNew = props.snippet === null;
  const initial = signal(props.initial);
  const form = signal<SnippetForm>({ ...props.initial, ...props.store.getState().editorDraft });
  const saving = signal(false);
  const contentMode = signal<ContentMode>("edit");
  const preview = signal<PreviewState>({ status: "loading" });

  const isChanged = computed(() => !sameForm(form(), initial()));
  const canSave = () => !saving() && (isNew || isChanged());
  const state = () => track(props.store);
  const setHasUnsavedChanges = computed(() => state().setHasUnsavedChanges);

  effect(() => {
    const report = setHasUnsavedChanges();
    const changed = isChanged();
    untracked(() => report(changed));
  });
  effect(() => {
    const report = setHasUnsavedChanges();
    return () => untracked(() => report(false));
  });

  const previewContent = computed(() => contentMode() === "preview" ? form().content : null);
  const previewSnippet = computed(() => state().previewSnippet);
  effect(() => {
    const content = previewContent();
    if (content === null) return;
    const expand = previewSnippet();
    let cancelled = false;
    preview.set({ status: "loading" });
    untracked(() => expand(content))
      .then((text) => {
        if (!cancelled) preview.set({ status: "ready", text });
      })
      .catch(() => {
        if (!cancelled) preview.set({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  });

  const updateForm = (changes: Partial<SnippetForm>) => {
    if (saving()) return;
    const next = { ...form(), ...changes };
    props.store.getState().setEditorDraft(sameForm(next, initial()) ? null : next);
    form.set(next);
  };
  const savedName = () => normalizeSnippetNameInput(form().name);
  const nameProblem = () => (form().name ? snippetNameProblem(savedName(), state().snippets, props.snippet ?? undefined) : null);
  const namePreview = () => (savedName() && !nameProblem() ? t("snippets.name.savedAs", { name: savedName() }) : null);

  const handleSave = async () => {
    if (!canSave()) return;
    const store = props.store;
    const { updateSnippet, createSnippet } = store.getState();
    const draft = props.draft;
    const name = savedName();
    const current = form();
    if (!name) {
      toast.error(t("settings.snippets.page.toast.nameRequired"));
      return;
    }
    const problem = nameProblem();
    if (problem) {
      toast.error(problem === "taken" ? t("snippets.name.taken", { name }) : t("snippets.name.invalid"));
      return;
    }
    if (!current.content.trim()) {
      toast.error(t("settings.snippets.page.toast.contentRequired"));
      return;
    }
    saving.set(true);
    try {
      const fields = { content: current.content, aliases: current.aliases, description: current.description };
      let result: SnippetSaveResult;
      const snippet = props.snippet;
      if (snippet) {
        const updates: SnippetUpdates = { ...fields };
        if (name !== snippet.name) updates.name = name;
        if (current.scope !== snippet.source) updates.scope = current.scope;
        result = await updateSnippet(snippet.name, updates);
      } else {
        result = await createSnippet(name, current.content, { ...fields, scope: current.scope });
      }
      if (!result.ok) {
        toast.error(result.reason === "taken" ? t("snippets.name.taken", { name }) : t("settings.snippets.page.toast.saveFailed"));
        return;
      }
      toast.success(t("settings.snippets.page.toast.saved"));
      const latest = store.getState();
      latest.setEditorDraft(null);
      initial.set(current);
      if (isNew && latest.snippetDraft === draft) {
        latest.setSnippetDraft(null);
        latest.setSelectedSnippet(name);
      }
    } finally {
      saving.set(false);
    }
  };

  const scopeOptions = () => [
    { value: "global", title: t("settings.common.scope.global") },
    ...(props.projectScopeAvailable ? [{ value: "project", title: t("settings.common.scope.project") }] : []),
  ];

  return (
    <SettingsPageLayout
      testID={props.testID}
      title={props.snippet ? `#${props.snippet.name}` : t("settings.snippets.page.title.new")}
      description={props.snippet?.filePath}
      showSaveStatus={false}
      fillHeight
    >
      <View class="flex-1" disabled={saving()} accessibilityElementsHidden={saving()}>
        <SettingsSection contentClass="space-y-4">
          <SettingsStackedField
            label={t("snippets.field.name")}
            description={isNew ? (
              <View
                testID={part(props.testID, "name-preview")}
                accessibilityLiveRegion="polite"
                tooltip={namePreview() && !saving() ? <TooltipContent>{namePreview()}</TooltipContent> : undefined}
                class="min-h-4 max-w-sm"
              >
                {namePreview() ? <Text class={cx("truncate text-muted-foreground", META)}>{namePreview()}</Text> : null}
              </View>
            ) : undefined}
            descriptionPlacement="after"
          >
            <View class="w-full max-w-sm min-w-0 flex-row items-center gap-2">
              <Input
                testID={part(props.testID, "name")}
                value={form().name}
                onChange={(value) => updateForm({ name: isNew ? value : normalizeSnippetNameInput(value) })}
                placeholder={t("settings.snippets.page.field.namePlaceholder")}
                label={t("snippets.field.name")}
                invalid={nameProblem() !== null}
                disabled={saving()}
                class="min-w-0 flex-1 px-2"
                inputClass={UI_LABEL}
              />
              <Select
                testID={part(props.testID, "scope")}
                label={t("snippets.field.scopeAria")}
                value={form().scope}
                options={scopeOptions()}
                onValueChange={(value) => updateForm({ scope: value === "project" ? "project" : "global" })}
                align="end"
                popupClass="min-w-32"
                renderValue={() => (
                  <Text class="min-w-0 shrink whitespace-nowrap text-foreground">{t(form().scope === "project" ? "settings.common.scope.project" : "settings.common.scope.global")}</Text>
                )}
                disabled={saving()}
                triggerClass="w-fit shrink-0"
              />
            </View>
          </SettingsStackedField>
          <SettingsStackedField label={t("settings.common.field.description")}>
            <Input
              testID={part(props.testID, "description-input")}
              value={form().description}
              onChange={(value) => updateForm({ description: value })}
              placeholder={t("settings.snippets.page.field.descriptionPlaceholder")}
              disabled={saving()}
              class="w-full max-w-sm px-2"
              inputClass={UI_LABEL}
            />
          </SettingsStackedField>
          <SettingsStackedField label={t("settings.snippets.page.field.aliases")}>
            <SnippetAliasesField
              aliases={form().aliases}
              onChange={(aliases: string[]) => updateForm({ aliases })}
              testID={part(props.testID, "aliases")}
              className="max-w-sm"
            />
          </SettingsStackedField>
        </SettingsSection>

        <SettingsSection
          settingsItem="snippets.content"
          title={t("settings.snippets.page.field.content")}
          info={t("settings.snippets.page.contentHint")}
          infoTestID={part(props.testID, "hint")}
          headerAction={(
            <SettingsChipGroup
              testID={part(props.testID, "mode")}
              value={contentMode()}
              onChange={(mode: ContentMode) => { if (!saving()) contentMode.set(mode); }}
              accessibilityLabel={t("settings.snippets.page.content.modeAria")}
              options={[
                { value: "edit", label: t("settings.snippets.page.content.edit"), disabled: saving(), testID: part(props.testID, "edit-mode") },
                { value: "preview", label: t("settings.snippets.page.content.preview"), disabled: saving(), testID: part(props.testID, "preview-mode") },
              ]}
            />
          )}
          class="flex flex-1 flex-col pb-0"
          contentClass="flex flex-1 flex-col"
        >
          {() =>
            contentMode() === "edit" ? (
              <Textarea
                testID={part(props.testID, "text")}
                value={form().content}
                onChange={(value) => updateForm({ content: value })}
                placeholder={t("settings.snippets.page.field.contentPlaceholder")}
                accessibilityLabel={t("settings.snippets.page.field.contentPlaceholder")}
                resizeLabel={t("textarea.resizeHandleAria")}
                disabled={saving()}
                outerClass="min-h-[240px] flex-1"
                class={cx("font-mono", META)}
              />
            ) : (
              <ScrollableOverlay
                frameTestID={part(props.testID, "preview")}
                outerClass="min-h-[240px] flex-1 rounded-[12px] bg-oc-tile"
                class="flex-col px-3 py-2.5"
              >
                {() => {
                  const state = preview();
                  if (state.status === "loading") return <View testID={part(props.testID, "preview-loading")} />;
                  if (state.status === "ready" && state.text) {
                    return <Text testID={part(props.testID, "preview-ready")} class={cx("whitespace-pre-wrap break-words font-mono text-foreground", META)}>{state.text}</Text>;
                  }
                  return (
                    <Text testID={part(props.testID, `preview-${state.status === "ready" ? "empty" : state.status}`)} class={cx("text-muted-foreground", META)}>
                      {state.status === "failed"
                        ? t("settings.snippets.page.preview.failed")
                        : t("settings.snippets.page.preview.empty")}
                    </Text>
                  );
                }}
              </ScrollableOverlay>
            )
          }
          <View class="flex-row pt-[0.84375rem]">
            <Button
              testID={part(props.testID, "save")}
              onPress={() => void handleSave()}
              disabled={!canSave()}
              size="xs"
              class="font-normal"
              label={t(saving() ? "settings.common.actions.saving" : "settings.common.actions.saveChanges")}
            />
          </View>
        </SettingsSection>
      </View>
    </SettingsPageLayout>
  );
}

type Selection = { key: string; selected: Snippet | null; draft: SnippetDraft | null };

const selectionOf = (store: SnippetsPageState | undefined): Selection | null => {
  const selectedName = store?.selectedSnippetName ?? null;
  if (!store || !selectedName) return null;
  const selected = store.snippets.find((snippet) => snippet.name === selectedName || snippet.aliases.includes(selectedName)) ?? null;
  const pending = store.snippetDraft;
  const draft = pending && pending.name === selectedName && !selected ? pending : null;
  if (!selected && !draft) return null;
  return { key: selected ? selected.filePath : `draft:${draft ? draftKey(draft) : ""}`, selected, draft };
};

const initialForm = ({ selected, draft }: Selection): SnippetForm => (selected
  ? {
    name: selected.name,
    scope: selected.source,
    description: selected.description ?? "",
    aliases: selected.aliases,
    content: selected.content,
  }
  : {
    name: draft?.name ?? "",
    scope: draft?.scope ?? "global",
    description: draft?.description ?? "",
    aliases: draft?.aliases ?? [],
    content: draft?.content ?? "",
  });

export function SnippetsPage(props: SnippetsPageProps) {
  const selection = computed(() => props.store ? selectionOf(track(props.store)) : null);
  const key = computed(() => selection()?.key ?? null);
  return () => {
    if (key() === null) return <EmptyState testID={part(props.testID, "empty")} />;
    const current = untracked(selection);
    const store = untracked(() => props.store);
    if (!store || !current) return null;
    return (
      <SnippetEditor
        testID={props.testID}
        store={props.store ?? store}
        snippet={selection()?.selected ?? null}
        draft={selection()?.draft ?? null}
        initial={initialForm(current)}
        projectScopeAvailable={props.projectScopeAvailable ?? false}
      />
    );
  };
}
