import { cleanup, effect, keymap, signal, Text, View, windowSize } from "nsh";

import { normalizeSnippetNameInput, snippetNameProblem, suggestSnippetName } from "@/lib/snippetNames";
import { useSnippetsStore, type SnippetQuickCreate, type SnippetScope } from "@/stores/useSnippetsStore";
import type { Snippet } from "@/types/snippet";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Input } from "./input/input";
import { Select } from "./select";
import { Textarea } from "./textarea";
import { toast } from "./toast";

export type SnippetWriteResult = { ok: true } | { ok: false; reason: "taken" | "failed" };

export type CreateSnippet = (
  name: string,
  content: string,
  options?: { aliases?: string[]; description?: string; scope?: SnippetScope },
) => Promise<SnippetWriteResult>;

export type SnippetQuickCreateDialogProps = {
  quickCreate?: SnippetQuickCreate | null;
  closeQuickCreate?: () => void;
  snippets?: readonly Snippet[];
  loadSnippets?: () => Promise<boolean>;
  createSnippet?: CreateSnippet;
  testID?: string;
};

const NO_SNIPPETS: readonly Snippet[] = [];
const NOT_SAVED: SnippetWriteResult = { ok: false, reason: "failed" };

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

// React's dialog is one app-level host reading useSnippetsStore's quickCreate (the # picker's "Add new
// snippet" and Save as snippet open it through openQuickCreate). A host that passes quickCreate keeps
// its own request; one that passes nothing is that app-level host, driven by the store.
export function SnippetQuickCreateDialog(props: SnippetQuickCreateDialogProps) {
  const stored = select(useSnippetsStore, (state) => state.quickCreate);
  const storedSnippets = select(useSnippetsStore, (state) => state.snippets);
  const fromStore = () => props.quickCreate === undefined;
  const request = () => (fromStore() ? stored() : props.quickCreate ?? null);
  const close = () => (fromStore() ? useSnippetsStore.getState().closeQuickCreate() : props.closeQuickCreate?.());
  return (
    <Dialog
      open={request() !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {/* A reactive child, not an immediately called one: called once, it kept the null of a dialog
          that mounted closed, so no request ever showed the form. */}
      {() => {
        const current = request();
        return current ? (
          <QuickCreateForm
            request={current}
            onDone={close}
            snippets={props.snippets ?? (fromStore() ? storedSnippets() : NO_SNIPPETS)}
            loadSnippets={props.loadSnippets ?? (fromStore() ? useSnippetsStore.getState().loadSnippets : undefined)}
            createSnippet={props.createSnippet ?? (fromStore() ? useSnippetsStore.getState().createSnippet : undefined)}
            testID={props.testID}
          />
        ) : null;
      }}
    </Dialog>
  );
}

type QuickCreateFormProps = {
  request: SnippetQuickCreate;
  onDone: () => void;
  snippets: readonly Snippet[];
  loadSnippets?: () => Promise<boolean>;
  createSnippet?: CreateSnippet;
  testID?: string;
};

function QuickCreateForm(props: QuickCreateFormProps) {
  const typedName = signal(props.request.name ?? suggestSnippetName(props.request.content, props.snippets));
  const scope = signal<SnippetScope>("global");
  const content = signal(props.request.content);
  const saving = signal(false);

  effect(() => {
    void props.loadSnippets?.();
  });

  const name = () => normalizeSnippetNameInput(typedName());
  const problem = () => snippetNameProblem(name(), props.snippets);
  const canSave = () => !saving() && problem() === null && content().trim().length > 0;

  const handleSave = async () => {
    if (!canSave()) return;
    const saved = name();
    saving.set(true);
    const result: SnippetWriteResult = props.createSnippet ? await props.createSnippet(saved, content(), { scope: scope() }) : NOT_SAVED;
    saving.set(false);
    if (!result.ok) {
      toast.error(result.reason === "taken" ? t("snippets.name.taken", { name: saved }) : t("settings.snippets.page.toast.saveFailed"));
      return;
    }
    toast.success(t("snippets.toast.saved", { name: saved }));
    props.request.onSaved?.(saved);
    props.onDone();
  };

  let unbind: (() => void)[] = [];
  const release = () => {
    for (const off of unbind) off();
    unbind = [];
  };
  cleanup(release);
  const bindSaveKeys = () => {
    release();
    const options = { forFocus: true, when: "always", overFocused: true } as const;
    unbind = [keymap.bind("mod+enter", () => void handleSave(), options), keymap.bind("ctrl+enter", () => void handleSave(), options)];
  };

  const status = () => {
    if (typedName().length > 0 && problem() === "taken") return { error: true, text: t("snippets.name.taken", { name: name() }) };
    if (typedName().length > 0 && problem() === "invalid") return { error: true, text: t("snippets.name.invalid") };
    if (problem() === null) return { error: false, text: t("snippets.name.savedAs", { name: name() }) };
    return null;
  };

  return (
    <DialogContent testID={sub(props.testID, "popup")} class="max-w-md">
      <DialogHeader testID={sub(props.testID, "header")}>
        <DialogTitle testID={sub(props.testID, "title")}>
          {props.request.content ? t("snippets.quickCreate.action") : t("snippets.quickCreate.titleNew")}
        </DialogTitle>
        <DialogDescription testID={sub(props.testID, "description")}>
          {t("snippets.quickCreate.description", { name: name() || "…" })}
        </DialogDescription>
      </DialogHeader>
      <View testID={sub(props.testID, "form")} class="flex-col gap-4">
        <View testID={sub(props.testID, "name-field")} class="flex-col gap-1.5">
          <Text class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t("snippets.field.name")}</Text>
          <View class="flex-row items-center gap-2">
            <Input
              testID={sub(props.testID, "name")}
              value={typedName()}
              onChange={(next) => typedName.set(next)}
              onSubmit={() => void handleSave()}
              invalid={typedName().length > 0 && problem() !== null}
              label={t("snippets.field.name")}
              placeholder={t("settings.snippets.page.field.namePlaceholder")}
              class="min-w-0 flex-1"
              autoFocus
            />
            <Select
              testID={sub(props.testID, "scope")}
              label={t("snippets.field.scopeAria")}
              options={[
                { value: "global", title: t("settings.common.scope.global") },
                { value: "project", title: t("settings.common.scope.project") },
              ]}
              value={scope()}
              onValueChange={(value) => scope.set(value === "project" ? "project" : "global")}
              align="end"
              triggerClass="w-fit shrink-0"
            />
          </View>
          <View testID={sub(props.testID, "status")} class="min-h-4" accessibilityLiveRegion="polite">
            {status() ? (
              <Text class={`truncate text-[12.5px] leading-[18px] ${status()?.error ? "text-status-error" : "text-muted-foreground"}`}>
                {status()?.text ?? ""}
              </Text>
            ) : null}
          </View>
        </View>
        <View testID={sub(props.testID, "content-group")} class="flex-col gap-1.5" onFocusIn={bindSaveKeys} onFocusOut={release}>
          <Text class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t("settings.snippets.page.field.content")}</Text>
          <Textarea
            testID={sub(props.testID, "content")}
            accessibilityLabel={t("settings.snippets.page.field.content")}
            value={content()}
            onChange={(next) => content.set(next)}
            placeholder={t("settings.snippets.page.field.contentPlaceholder")}
            fieldMinHeight={118}
            class={`max-h-[${Math.round(windowSize().height * 0.4)}px] font-mono text-[12.5px] leading-[18px]`}
          />
        </View>
        <DialogFooter testID={sub(props.testID, "footer")}>
          <Button testID={sub(props.testID, "cancel")} variant="ghost" onPress={() => props.onDone()} label={t("settings.common.actions.cancel")} />
          <Button
            testID={sub(props.testID, "save")}
            disabled={!canSave()}
            onPress={() => void handleSave()}
            label={saving() ? t("settings.common.actions.saving") : t("snippets.quickCreate.save")}
          />
        </DialogFooter>
      </View>
    </DialogContent>
  );
}
