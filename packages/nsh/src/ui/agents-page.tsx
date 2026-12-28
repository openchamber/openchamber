import { computed, Text, View } from "nsh";

import { parseModelIdentifier } from "@/lib/modelIdentifier";
import { t } from "../lib/i18n";
import { AgentPermissionsEditor } from "./agent-permissions-editor";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ModelSelector } from "./model-selector";
import { NumberInput } from "./number-input/number-input";
import { Select } from "./select";
import { SettingsColorField } from "./settings-color-field";
import { SettingsLegacyFormatNote } from "./settings-legacy-format-note";
import { SettingsPageLayout } from "./settings-page-layout";
import {
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS,
} from "./settings-section";
import { Textarea } from "./textarea";
import type { AgentsPageProps, Mode } from "./agents-page-model";
import { createAgentForm } from "./agents-page-state";

export type { AgentVariantProvider, AgentsPageDraft } from "./agents-page-model";

export function AgentsPage(props: AgentsPageProps) {
  const agentForm = createAgentForm(props);
  const {
    id, formReady, selectionKey, permissionsRevision, selectedAgentName, isNewAgent, storedAt, failedSelection, readAttempt, draftName,
    requestSave, draftScope, dir, description, runtimeDescription, mode, color, model, variant, showCustomVariant,
    editingCustomVariant, temperature, topP, steps, system, runtimeSystem, selectedAgent, registerPermissionsSave,
    takeKeptPermissionsChange, handleCreate, isCreating, handleCancelCreate,
  } = agentForm;

  const clearButton = (testID: string, label: string, onPress: () => void) => (
    <Button
      testID={id(testID)}
      size="sm"
      variant="ghost"
      disabled={!formReady()}
      onPress={onPress}
      class={SETTINGS_ICON_BUTTON_CLASS}
      accessibilityLabel={label}
    >
      <Icon name="close" class="size-4" />
    </Button>
  );

  const infoLines = (first: string, second: string) => (
    <View class="gap-1">
      <Text>{first}</Text>
      <Text>{second}</Text>
    </View>
  );

  const editorOf = computed(() => ({ selection: selectionKey(), revision: permissionsRevision() }));

  const emptyState = (
    <View testID={props.testID} class="flex h-full items-center justify-center">
      <View testID={id("empty")} class="items-center text-center text-muted-foreground">
        <Icon name="robot-2" class="mx-auto mb-3 h-12 w-12 opacity-50" />
        <Text testID={id("empty-title")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t("settings.agents.page.empty.title")}</Text>
        <Text testID={id("empty-description")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] mt-1 opacity-75">{t("settings.agents.page.empty.description")}</Text>
      </View>
    </View>
  );

  return (
    <If when={selectedAgentName()} else={emptyState}>
      <SettingsPageLayout
        testID={props.testID}
        title={isNewAgent() ? t("settings.agents.page.title.new") : selectedAgentName() ?? ""}
        description={isNewAgent() ? t("settings.agents.page.subtitle.new") : t("settings.agents.page.subtitle.edit")}
      >
        <If when={isNewAgent() ? null : storedAt()}>
          {(stored) => <SettingsLegacyFormatNote testID={id("legacy-note")} legacy={stored().legacy} path={stored().path} />}
        </If>
        <If when={!isNewAgent() && storedAt()?.source === "none"}>
          <View testID={id("runtime-note")} class={`mb-4 flex flex-row items-start gap-1.5 ${SETTINGS_HELPER_CLASS}`}>
            <Icon name="information" class="mt-[0.15625rem] h-3.5 w-3.5 shrink-0 opacity-70" />
            <Text class="min-w-0 flex-1">{t("settings.agents.page.runtimeProvided.note")}</Text>
          </View>
        </If>
        <If when={!formReady() && failedSelection() === selectionKey()}>
          <View testID={id("load-failed")} class="mb-4 flex flex-row items-center gap-3">
            <Text testID={id("load-failed-text")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{t("settings.agents.page.state.loadFailed")}</Text>
            <Button
              testID={id("retry")}
              variant="outline"
              size="xs"
              onPress={() => readAttempt.set(readAttempt() + 1)}
              label={t("settings.agents.page.permissionsEditor.actions.retry")}
            />
          </View>
        </If>
        <View
          testID={id("form")}
          disabled={!formReady()}
          accessibilityState={{ disabled: !formReady(), busy: !formReady() }}
        >
          <SettingsSection testID={id("identity")} class="border-t-0 pt-0" title={t("settings.agents.page.section.identityRole")} contentClass="gap-3">
            <If when={isNewAgent()}>
              <SettingsFieldRow settingsItem="agents.name" label={t("settings.agents.page.field.agentName")}>
                <View class="flex flex-row items-center">
                  <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground me-1">@</Text>
                  <Input
                    testID={id("name")}
                    value={draftName()}
                    onChange={(value) => draftName.set(value)}
                    onBlur={requestSave}
                    placeholder={t("settings.agents.page.field.agentNamePlaceholder")}
                    disabled={!formReady()}
                    size="compact"
                    class="h-7 w-40 px-2"
                  />
                </View>
                <Select
                  testID={id("scope")}
                  label={draftScope() === "project" ? t("settings.common.scope.project") : t("settings.common.scope.global")}
                  value={draftScope()}
                  onValueChange={(value) => draftScope.set(value === "project" ? "project" : "user")}
                  disabled={!formReady()}
                  align="end"
                  triggerClass="w-fit min-w-[100px]"
                  options={[
                    { value: "user", title: t("settings.common.scope.global") },
                    { value: "project", title: t("settings.common.scope.project"), disabled: !(props.projectScopeAvailable ?? Boolean(dir())) },
                  ]}
                  renderOption={(option) => (
                    <View class="flex flex-row items-center gap-2">
                      <Icon name={option.value === "project" ? "folder" : "user-3"} class="h-3.5 w-3.5" />
                      <Text>{option.title}</Text>
                    </View>
                  )}
                />
              </SettingsFieldRow>
            </If>

            <SettingsStackedField label={t("settings.common.field.description")} controlClass="w-full max-w-none">
              <Textarea
                testID={id("description-input")}
                value={description()}
                onChange={(value) => description.set(value)}
                onBlur={requestSave}
                placeholder={runtimeDescription() || t("settings.agents.page.field.descriptionPlaceholder")}
                accessibilityLabel={t("settings.common.field.description")}
                disabled={!formReady()}
                class="w-full min-h-[60px] bg-transparent"
              />
            </SettingsStackedField>

            <SettingsStackedField
              settingsItem="agents.mode"
              label={t("settings.agents.page.field.mode")}
              info={t("settings.agents.page.field.modeTooltip")}
            >
              <SettingsChipGroup
                testID={id("mode")}
                accessibilityLabel={t("settings.agents.page.field.mode")}
                value={mode()}
                onChange={(next: Mode) => {
                  mode.set(next);
                  requestSave();
                }}
                options={[
                  { value: "primary", label: t("settings.agents.page.mode.primary"), disabled: !formReady() },
                  { value: "subagent", label: t("settings.agents.page.mode.subagent"), disabled: !formReady() },
                  { value: "all", label: t("settings.agents.page.mode.all"), disabled: !formReady() },
                ]}
              />
            </SettingsStackedField>

            <SettingsStackedField
              settingsItem="agents.color"
              label={t("settings.agents.page.field.color")}
              info={t("settings.agents.page.field.colorTooltip")}
            >
              <SettingsColorField
                testID={id("color")}
                value={color()}
                labels={{
                  empty: t("settings.agents.page.field.colorAutomatic"),
                  swatch: (swatch: string) => t("settings.agents.page.field.colorSwatchAria", { color: swatch }),
                  custom: t("settings.agents.page.field.colorCustomAria"),
                  hex: t("settings.agents.page.field.colorHexAria"),
                }}
                onChange={(next: string) => {
                  color.set(next);
                  requestSave();
                }}
              />
            </SettingsStackedField>
          </SettingsSection>

          <SettingsSection testID={id("model-section")} title={t("settings.agents.page.section.modelParameters")} contentClass="gap-3">
            <SettingsFieldRow settingsItem="agents.model" label={t("settings.agents.page.field.overrideModel")}>
              <ModelSelector
                testID={id("model")}
                disabled={!formReady()}
                directory={dir()}
                providerId={parseModelIdentifier(model())?.providerId ?? ""}
                modelId={parseModelIdentifier(model())?.modelId ?? ""}
                variant={variant()}
                onVariantChange={(value: string | undefined) => {
                  variant.set(value ?? "");
                  requestSave();
                }}
                onChange={(providerId: string, modelId: string) => {
                  model.set(providerId && modelId ? `${providerId}/${modelId}` : "");
                  variant.set("");
                  requestSave();
                }}
              />
            </SettingsFieldRow>

            <If when={showCustomVariant()}>
              <SettingsFieldRow
                label={t("settings.agents.page.field.variant")}
                info={infoLines(t("settings.agents.page.field.variantTooltip"), t("settings.agents.page.field.variantHint"))}
              >
                <Input
                  testID={id("variant")}
                  value={variant()}
                  onChange={(value) => variant.set(value)}
                  onFocus={() => editingCustomVariant.set(true)}
                  onBlur={() => {
                    editingCustomVariant.set(false);
                    requestSave();
                  }}
                  placeholder={t("settings.agents.page.field.variantPlaceholder")}
                  disabled={!formReady()}
                  class="h-8 w-40 rounded-md px-3"
                />
                <If when={variant()}>
                  {clearButton("variant-clear", t("settings.common.actions.clear"), () => {
                    variant.set("");
                    requestSave();
                  })}
                </If>
              </SettingsFieldRow>
            </If>

            <SettingsFieldRow
              settingsItem="agents.temperature"
              label={t("settings.agents.page.field.temperature")}
              info={infoLines(t("settings.agents.page.field.temperatureTooltip"), t("settings.agents.page.field.temperatureRange"))}
            >
              <NumberInput
                testID={id("temperature")}
                value={temperature()}
                fallbackValue={0.7}
                onValueChange={(next) => {
                  temperature.set(next);
                  requestSave();
                }}
                onClear={() => {
                  temperature.set(undefined);
                  requestSave();
                }}
                min={0}
                max={2}
                step={0.1}
                placeholder="—"
                emptyLabel="—"
                label={t("settings.agents.page.field.temperature")}
                onBlur={requestSave}
                disabled={!formReady()}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              />
              <If when={temperature() !== undefined}>
                {clearButton("temperature-clear", t("settings.agents.page.field.clearTemperatureAria"), () => {
                  temperature.set(undefined);
                  requestSave();
                })}
              </If>
            </SettingsFieldRow>

            <SettingsFieldRow
              settingsItem="agents.top-p"
              label={t("settings.agents.page.field.topP")}
              info={infoLines(t("settings.agents.page.field.topPTooltip"), t("settings.agents.page.field.topPRange"))}
            >
              <NumberInput
                testID={id("top-p")}
                value={topP()}
                fallbackValue={0.9}
                onValueChange={(next) => {
                  topP.set(next);
                  requestSave();
                }}
                onClear={() => {
                  topP.set(undefined);
                  requestSave();
                }}
                min={0}
                max={1}
                step={0.1}
                placeholder="—"
                emptyLabel="—"
                label={t("settings.agents.page.field.topP")}
                onBlur={requestSave}
                disabled={!formReady()}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              />
              <If when={topP() !== undefined}>
                {clearButton("top-p-clear", t("settings.agents.page.field.clearTopPAria"), () => {
                  topP.set(undefined);
                  requestSave();
                })}
              </If>
            </SettingsFieldRow>

            <SettingsFieldRow
              settingsItem="agents.steps"
              label={t("settings.agents.page.field.steps")}
              info={t("settings.agents.page.field.stepsTooltip")}
            >
              <NumberInput
                testID={id("steps")}
                value={steps()}
                fallbackValue={20}
                onValueChange={(next) => {
                  steps.set(next);
                  requestSave();
                }}
                onClear={() => {
                  steps.set(undefined);
                  requestSave();
                }}
                min={1}
                max={1000}
                step={1}
                placeholder="—"
                emptyLabel="—"
                label={t("settings.agents.page.field.steps")}
                onBlur={requestSave}
                disabled={!formReady()}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              />
              <If when={steps() !== undefined}>
                {clearButton("steps-clear", t("settings.agents.page.field.clearStepsAria"), () => {
                  steps.set(undefined);
                  requestSave();
                })}
              </If>
            </SettingsFieldRow>
          </SettingsSection>

          <SettingsSection testID={id("system-section")} title={t("settings.agents.page.section.systemPrompt")} settingsItem="agents.system-prompt">
            <Textarea
              testID={id("system")}
              value={system()}
              onChange={(value) => system.set(value)}
              onBlur={requestSave}
              placeholder={runtimeSystem() || t("settings.agents.page.field.systemPromptPlaceholder")}
              accessibilityLabel={t("settings.agents.page.section.systemPrompt")}
              disabled={!formReady()}
              fieldHeight={154}
              fieldMinHeight={120}
              class="w-full font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] bg-transparent"
            />
          </SettingsSection>
        </View>

        <If when={!isNewAgent() ? selectedAgent() : null}>
          {(agent) => (
            <View>
              <Each of={[editorOf()]} key={({ selection, revision }) => `${selection}#${revision}`}>
                {(editor) => (
                  <AgentPermissionsEditor
                    testID={id("permissions")}
                    agent={agent()}
                    registerSave={registerPermissionsSave(editor().selection)}
                    takeKeptChange={takeKeptPermissionsChange(editor().selection)}
                    requestSave={requestSave}
                    settingsDirectory={dir()}
                    fetchAgentPermissions={props.fetchAgentPermissions}
                    updateAgent={props.updateAgent}
                    loadMcpConfigs={props.loadMcpConfigs}
                    mcpServers={props.mcpServers}
                    mcpStatus={props.mcpStatus}
                  />
                )}
              </Each>
            </View>
          )}
        </If>

        <If when={isNewAgent()}>
          <View testID={id("create-actions")} class="flex flex-row items-center gap-2 pb-8">
            <Button
              testID={id("create")}
              onPress={() => void handleCreate()}
              disabled={isCreating() || !draftName().trim()}
              size="xs"
              class="font-normal"
              label={isCreating() ? t("settings.common.actions.saving") : t("settings.common.actions.create")}
            />
            <Button
              testID={id("cancel")}
              variant="ghost"
              onPress={handleCancelCreate}
              disabled={isCreating()}
              size="xs"
              class="font-normal"
              label={t("settings.common.actions.cancel")}
            />
          </View>
        </If>
      </SettingsPageLayout>
    </If>
  );
}
