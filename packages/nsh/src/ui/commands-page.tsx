import { computed, effect, signal, Text, untracked, View } from "nsh";

import { formatModelSelection, parseModelIdentifier, parseModelSelection } from "@/lib/modelIdentifier";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import type { Command, CommandConfig, CommandScope } from "@/stores/useCommandsStore";

import { t } from "../lib/i18n";
import {
  AUTOSAVE_SAVED,
  AUTOSAVE_UNCHANGED,
  autosaveFailed,
  useAutosave,
  type AutosaveResult,
} from "../ported/components/sections/shared/SettingsAutosave";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { AgentSelector } from "./commands-agent-selector";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ModelSelector } from "./model-selector";
import { Select } from "./select";
import { SettingsLegacyFormatNote } from "./settings-legacy-format-note";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsFieldRow, SettingsSection } from "./settings-section";
import { Switch } from "./switch";
import { Textarea } from "./textarea";
import { toast } from "./toast";

export type CommandDraft = {
  name: string;
  scope: CommandScope;
  description?: string;
  agent?: string | null;
  model?: string | null;
  template?: string;
  subagent?: boolean;
};

export type CommandsStoreView = {
  readonly selectedCommandName: string | null;
  readonly commands: readonly Command[];
  readonly commandDraft: CommandDraft | null;
  getCommandByName: (name: string, directory?: string | null) => Command | undefined;
  createCommand: (config: CommandConfig, directory?: string | null) => Promise<boolean>;
  updateCommand: (name: string, config: Partial<CommandConfig>, directory?: string | null) => Promise<boolean>;
  setCommandDraft: (draft: CommandDraft | null) => void;
  setSelectedCommand: (name: string | null) => void;
};

export type CommandsPageProps = {
  commandsStore?: CommandsStoreView;
  settingsDirectory?: string | null;
  hasSettingsCheckout?: boolean;
  testID?: string;
};

type CommandFields = {
  description: string;
  agent: string;
  model: string;
  variant: string;
  subagent: boolean;
  template: string;
};

type CommandFormState = CommandFields & { draftName: string; draftScope: CommandScope };

const EMPTY_STORE: CommandsStoreView = {
  selectedCommandName: null,
  commands: [],
  commandDraft: null,
  getCommandByName: () => undefined,
  createCommand: async () => false,
  updateCommand: async () => false,
  setCommandDraft: () => undefined,
  setSelectedCommand: () => undefined,
};

const modelOf = (selection: string | null | undefined) => {
  const parsed = parseModelSelection(selection);
  return {
    model: parsed ? `${parsed.providerID}/${parsed.modelID}` : "",
    variant: parsed?.variant || "",
  };
};

const writtenForm = (config: CommandConfig): CommandFormState => ({
  draftName: "",
  draftScope: "user",
  description: config.description || "",
  agent: config.agent || "",
  ...modelOf(config.model),
  subagent: config.subagent === true,
  template: config.template || "",
});

export function CommandsPage(props: CommandsPageProps) {
  const store = () => props.commandsStore ?? EMPTY_STORE;
  const directory = () => props.settingsDirectory ?? null;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const selectedCommandName = () => store().selectedCommandName;
  const selectedCommand = () => {
    const name = selectedCommandName();
    return name ? store().getCommandByName(name, directory()) ?? null : null;
  };
  const isNewCommand = computed(() => {
    const draft = store().commandDraft;
    return Boolean(draft && draft.name === selectedCommandName() && !selectedCommand());
  });

  const draftName = signal("");
  const draftScope = signal<CommandScope>("user");
  const description = signal("");
  const agent = signal("");
  const model = signal("");
  const variant = signal("");
  const subagent = signal(false);
  const template = signal("");
  const isCreating = signal(false);
  let saved: CommandFormState | null = null;
  let formIdentitySeen: string | null = null;
  let writeEcho: { identity: string; form: CommandFormState } | null = null;
  let filledDraft: { key: string; draft: CommandDraft } | null = null;

  const formIdentity = () => JSON.stringify([directory(), selectedCommandName()]);

  const draftNeedsFill = (key: string, draft: CommandDraft | null) => {
    if (!draft) {
      filledDraft = null;
      return false;
    }
    if (filledDraft?.key === key && filledDraft.draft === draft) return false;
    filledDraft = { key, draft };
    return true;
  };

  const fill = (form: CommandFormState) => {
    description.set(form.description);
    agent.set(form.agent);
    model.set(form.model);
    variant.set(form.variant);
    subagent.set(form.subagent);
    template.set(form.template);
    saved = form;
  };

  effect(() => {
    const identity = formIdentity();
    const draft = store().commandDraft;
    const newCommand = isNewCommand();
    const command = selectedCommand();
    void store().commands;
    untracked(() => {
      const sameCommand = formIdentitySeen === identity;
      formIdentitySeen = identity;
      const fillDraft = draftNeedsFill(identity, newCommand ? draft : null);
      if (fillDraft && draft) {
        const form: CommandFormState = {
          draftName: draft.name || "",
          draftScope: draft.scope || "user",
          description: draft.description || "",
          agent: draft.agent || "",
          ...modelOf(draft.model),
          subagent: draft.subagent === true,
          template: draft.template || "",
        };
        draftName.set(form.draftName);
        draftScope.set(form.draftScope);
        fill(form);
      } else if (command) {
        const form: CommandFormState = { ...writtenForm(command), draftName: "", draftScope: "user" };
        const pending = writeEcho;
        const echoes = [saved, pending?.identity === identity ? pending.form : null];
        if (sameCommand && echoes.some((echo) => echo
          && echo.description === form.description
          && echo.agent === form.agent
          && echo.model === form.model
          && echo.variant === form.variant
          && echo.subagent === form.subagent
          && echo.template === form.template)) {
          return;
        }
        fill(form);
      }
    });
  });

  const currentFields = (): CommandFields => ({
    description: description(),
    agent: agent(),
    model: model(),
    variant: variant(),
    subagent: subagent(),
    template: template(),
  });

  const buildConfig = (commandName: string, fields: CommandFields, scope?: CommandScope): CommandConfig => {
    const trimmedAgent = fields.agent.trim();
    const parsedModel = parseModelIdentifier(fields.model.trim());
    const joinedModel = parsedModel
      ? formatModelSelection({ providerID: parsedModel.providerId, modelID: parsedModel.modelId, variant: fields.variant.trim() || undefined })
      : null;
    return {
      name: commandName,
      description: fields.description.trim() || undefined,
      agent: trimmedAgent === "" ? null : trimmedAgent,
      model: joinedModel,
      subagent: fields.subagent,
      template: fields.template.trim(),
      scope,
    };
  };

  const prepareSave = () => {
    const commandName = selectedCommandName()?.trim();
    const isNew = isNewCommand();
    const fields = currentFields();
    const identity = formIdentity();
    const target = directory();
    return async (): Promise<AutosaveResult> => {
      const before = saved;
      if (isNew || !before || !commandName) return AUTOSAVE_UNCHANGED;
      const unchanged = fields.description.trim() === before.description.trim()
        && fields.agent.trim() === before.agent.trim()
        && fields.model.trim() === before.model.trim()
        && fields.variant.trim() === before.variant.trim()
        && fields.subagent === before.subagent
        && fields.template.trim() === before.template.trim();
      if (unchanged) return AUTOSAVE_UNCHANGED;
      if (!fields.template.trim()) return autosaveFailed(t("settings.commands.page.toast.templateRequired"));
      const config = buildConfig(commandName, fields);
      const pending = { identity, form: writtenForm(config) };
      writeEcho = pending;
      const runtimeActive = captureRuntimeInstance();
      try {
        const success = await store().updateCommand(commandName, config, target);
        if (!success) return autosaveFailed(t("settings.commands.page.toast.updateFailed"));
        if (runtimeActive() && formIdentitySeen === identity) saved = pending.form;
        return AUTOSAVE_SAVED;
      } finally {
        if (writeEcho === pending) writeEcho = null;
      }
    };
  };

  const autosave = useHook(() => useAutosave(prepareSave(), formIdentity()));
  const requestSave = () => autosave().requestSave();

  const handleCreate = async () => {
    const commandName = draftName().trim().replace(/\s+/g, "-");
    if (!commandName) {
      toast.error(t("settings.commands.sidebar.toast.commandNameRequired"));
      return;
    }
    if (!template().trim()) {
      toast.error(t("settings.commands.page.toast.templateRequired"));
      return;
    }
    if (store().commands.some((command) => command.name === commandName)) {
      toast.error(t("settings.commands.sidebar.toast.commandExists"));
      return;
    }
    isCreating.set(true);
    const draft = store().commandDraft;
    const selectedBefore = selectedCommandName();
    const runtimeActive = captureRuntimeInstance();
    const draftActive = () => runtimeActive() && store().commandDraft === draft;
    try {
      const config = buildConfig(commandName, currentFields(), draftScope());
      const success = await store().createCommand(config, directory());
      if (!draftActive()) return;
      if (success) {
        store().setCommandDraft(null);
        if (store().selectedCommandName === selectedBefore) {
          saved = writtenForm(config);
          store().setSelectedCommand(commandName);
        }
        toast.success(t("settings.commands.page.toast.created"));
      } else {
        toast.error(t("settings.commands.page.toast.createFailed"));
      }
    } catch {
      if (!runtimeActive()) return;
      toast.error(t("settings.commands.page.toast.saveUnexpectedError"));
    } finally {
      isCreating.set(false);
    }
  };

  const handleCancelCreate = () => {
    store().setCommandDraft(null);
    store().setSelectedCommand(null);
  };

  const scopeOptions = () => [
    { value: "user", title: t("settings.common.scope.global") },
    { value: "project", title: t("settings.common.scope.project"), disabled: props.hasSettingsCheckout !== true },
  ];

  const emptyState = (
    <View testID={props.testID} class="h-full items-center justify-center">
      <View class="items-center text-muted-foreground">
        <Icon name="terminal-box" class="mb-3 h-12 w-12 opacity-50" />
        <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t("settings.commands.page.empty.title")}</Text>
        <Text class="mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] opacity-75">{t("settings.commands.page.empty.description")}</Text>
      </View>
    </View>
  );

  return (
    <If when={selectedCommandName()} else={emptyState}>
      <View testID={props.testID} class="h-full">
        <SettingsPageLayout
          title={isNewCommand() ? t("settings.commands.page.title.new") : `/${selectedCommandName() ?? ""}`}
          description={isNewCommand() ? t("settings.commands.page.subtitle.new") : t("settings.commands.page.subtitle.edit")}
        >
          <If when={isNewCommand() ? null : selectedCommand()}>
            {(command) => <SettingsLegacyFormatNote legacy={command().legacy === true} path={command().path} />}
          </If>
          <SettingsSection title={t("settings.commands.page.section.identity")} contentClass="space-y-0">
            <If when={isNewCommand()}>
              <SettingsFieldRow settingsItem="commands.name" label={t("settings.commands.page.field.commandName")}>
                <View class="flex-row items-center">
                  <Text class="me-1 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">/</Text>
                  <Input
                    testID={id("name")}
                    value={draftName()}
                    onChange={(value) => draftName.set(value)}
                    placeholder={t("settings.commands.page.field.commandNamePlaceholder")}
                    size="compact"
                    class="w-40"
                    inputClass="px-2"
                  />
                </View>
                <Select
                  testID={id("scope")}
                  label={t("settings.commands.page.field.commandName")}
                  value={draftScope()}
                  options={scopeOptions()}
                  align="end"
                  triggerClass="w-fit min-w-[100px]"
                  onValueChange={(value) => draftScope.set(value === "project" ? "project" : "user")}
                  renderOption={(option) => (
                    <View class="flex-row items-center gap-2">
                      <Icon name={option.value === "project" ? "folder" : "user-3"} class="h-3.5 w-3.5" />
                      <Text>{option.title}</Text>
                    </View>
                  )}
                />
              </SettingsFieldRow>
            </If>
            <View class="py-1.5">
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t("settings.common.field.description")}</Text>
              <View class="mt-1.5">
                <Textarea
                  testID={id("description")}
                  value={description()}
                  onChange={(value) => description.set(value)}
                  onBlur={requestSave}
                  placeholder={t("settings.commands.page.field.descriptionPlaceholder")}
                  accessibilityLabel={t("settings.common.field.description")}
                  class="min-h-[60px] w-full bg-transparent"
                />
              </View>
            </View>
          </SettingsSection>

          <SettingsSection title={t("settings.commands.page.section.executionContext")} contentClass="space-y-0">
            <SettingsFieldRow settingsItem="commands.agent" label={t("settings.commands.page.field.overrideAgent")}>
              <AgentSelector
                directory={directory()}
                agentName={agent()}
                onChange={(agentName: string) => {
                  agent.set(agentName);
                  requestSave();
                }}
              />
            </SettingsFieldRow>
            <SettingsFieldRow settingsItem="commands.model" label={t("settings.agents.page.field.overrideModel")}>
              <ModelSelector
                directory={directory()}
                providerId={parseModelIdentifier(model())?.providerId ?? ""}
                modelId={parseModelIdentifier(model())?.modelId ?? ""}
                onChange={(providerId: string, modelId: string) => {
                  model.set(providerId && modelId ? `${providerId}/${modelId}` : "");
                  requestSave();
                }}
              />
            </SettingsFieldRow>
            <SettingsFieldRow
              settingsItem="commands.variant"
              label={t("settings.agents.page.field.variant")}
              info={t("settings.agents.page.field.variantTooltip")}
            >
              <Input
                testID={id("variant")}
                value={variant()}
                onChange={(value) => variant.set(value)}
                onBlur={requestSave}
                placeholder={t("settings.agents.page.field.variantPlaceholder")}
                label={t("settings.agents.page.field.variant")}
                disabled={!model() && !variant()}
                class="w-40 rounded-md"
                inputClass="px-3"
              />
            </SettingsFieldRow>
            <SettingsFieldRow
              settingsItem="commands.subagent"
              label={t("settings.commands.page.field.subagent")}
              info={t("settings.commands.page.field.subagentTooltip")}
            >
              <Switch
                testID={id("subagent")}
                checked={subagent()}
                label={t("settings.commands.page.field.subagent")}
                onChange={(checked) => {
                  subagent.set(checked);
                  requestSave();
                }}
              />
            </SettingsFieldRow>
          </SettingsSection>

          <SettingsSection title={t("settings.commands.page.section.template")} settingsItem="commands.template">
            <Textarea
              testID={id("template")}
              value={template()}
              onChange={(value) => template.set(value)}
              onBlur={requestSave}
              placeholder={t("settings.commands.page.field.templatePlaceholder")}
              accessibilityLabel={t("settings.commands.page.section.template")}
              fieldHeight={226}
              fieldMinHeight={160}
              class="w-full bg-transparent font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
            />
            <Text testID={id("template-hint")} class="mt-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              <Text class="font-mono text-foreground">$ARGUMENTS</Text>
              {` ${t("settings.commands.page.templateHint.userInput")} · `}
              <Text class="font-mono text-foreground">!`cmd`</Text>
              {` ${t("settings.commands.page.templateHint.shellOutput")} · `}
              <Text class="font-mono text-foreground">@file</Text>
              {` ${t("settings.commands.page.templateHint.fileContents")}`}
            </Text>
            <If when={isNewCommand()}>
              <View class="flex-row items-center gap-2 pt-3">
                <Button
                  testID={id("create")}
                  size="xs"
                  class="font-normal"
                  disabled={isCreating() || !draftName().trim() || !template().trim()}
                  label={isCreating() ? t("settings.common.actions.saving") : t("settings.common.actions.create")}
                  onPress={() => void handleCreate()}
                />
                <Button
                  testID={id("cancel")}
                  variant="ghost"
                  size="xs"
                  class="font-normal"
                  disabled={isCreating()}
                  label={t("settings.common.actions.cancel")}
                  onPress={handleCancelCreate}
                />
              </View>
            </If>
          </SettingsSection>
        </SettingsPageLayout>
      </View>
    </If>
  );
}
