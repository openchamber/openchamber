import { batch, computed, effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import type { CustomEndpointFormat, CustomEndpointInput, RoutingState, testClassifier } from "@/lib/routing/routingApi";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ClassifierTestButton } from "./classifier-test-button";
import type { ClassifierTestButtonProps } from "./classifier-test-button";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { SettingsChipGroup, SettingsFieldRow, SettingsSection, SETTINGS_DESCRIPTION_CLASS } from "./settings-section";

type SavedEndpoint = NonNullable<RoutingState["customEndpoint"]>;

export type CustomEndpointFieldsProps = {
  customEndpoint?: (Omit<SavedEndpoint, "format"> & { format?: CustomEndpointFormat }) | null;
  setCustomEndpoint?: (endpoint: CustomEndpointInput) => Promise<void>;
  clearCustomEndpoint?: () => Promise<void>;
  testClassifier?: typeof testClassifier;
  directory?: string;
  classifierSourceNames?: ClassifierTestButtonProps["classifierSourceNames"];
  testID?: string;
};

const FORMAT_LABEL = {
  systemone: "settings.classification.custom.format.systemone",
  decisions: "settings.classification.custom.format.decisions",
} as const;

function EndpointInput(props: {
  testID?: string;
  label: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  type?: "url" | "password";
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <View class="group relative w-full min-w-0 flex-row items-center gap-2">
      <Input
        testID={props.testID}
        role={props.type === "password" ? undefined : "textbox"}
        accessibilityLabel={props.label}
        accessibilityState={{ disabled: props.disabled }}
        value={props.value}
        placeholder={props.placeholder}
        keyboardType={props.type === "url" ? "url" : undefined}
        masked={props.type === "password"}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect={false}
        disabled={props.disabled}
        readonly={props.disabled}
        onChange={({ value }) => props.onChange(value)}
        onSubmit={props.onSubmit}
        submitBehavior="submit"
        class={`${FIELD_SURFACE} h-8 min-w-0 flex-1 px-3 py-1 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] placeholder:text-muted-foreground ${props.disabled ? "opacity-50" : ""}`}
      />
      <View class={`pointer-events-none absolute inset-0 ${props.disabled ? "opacity-50" : ""}`}>
        <FieldEdges radius={7} />
      </View>
    </View>
  );
}

export function CustomEndpointFields(props: CustomEndpointFieldsProps) {
  const saved = () => props.customEndpoint;
  const pinned = computed(() => saved()?.pinned === true);
  const editableUrl = computed(() => saved()?.urlRedacted ? "" : saved()?.url ?? "");
  const savedModel = computed(() => saved()?.model ?? "");
  const savedFormat = computed(() => saved()?.format ?? "systemone");
  const url = signal(editableUrl());
  const model = signal(savedModel());
  const format = signal<CustomEndpointFormat>(savedFormat());
  const key = signal("");
  const busy = signal(false);
  const error = signal<string | null>(null);

  effect(() => {
    const next = { url: editableUrl(), model: savedModel(), format: savedFormat() };
    batch(() => {
      url.set(next.url);
      model.set(next.model);
      format.set(next.format);
    });
  });

  const run = async (action: () => Promise<void>) => {
    if (busy() || saved()?.pinned) return;
    batch(() => {
      busy.set(true);
      error.set(null);
    });
    try {
      await action();
      key.set("");
    } catch (failure) {
      error.set(failure instanceof Error ? failure.message : String(failure));
    } finally {
      busy.set(false);
    }
  };
  const canSave = () => url().trim().length > 0 && model().trim().length > 0;
  const draftEndpoint = (): CustomEndpointInput | null => {
    if (!canSave()) return null;
    const endpoint: CustomEndpointInput = { url: url().trim(), model: model().trim() };
    const typedKey = key().trim();
    if (typedKey) endpoint.key = typedKey;
    if (format() === "decisions") endpoint.format = "decisions";
    return endpoint;
  };
  const handleSave = () => {
    const endpoint = draftEndpoint();
    const save = props.setCustomEndpoint;
    if (endpoint && save) void run(() => save(endpoint));
  };
  const handleRemove = () => {
    const clear = props.clearCustomEndpoint;
    if (clear) void run(clear);
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const changeFormat = (next: CustomEndpointFormat) => {
    if (!busy()) format.set(next);
  };
  const testsSaved = () => Boolean(saved()?.urlRedacted && !url());
  const testDisabled = () => busy() || (testsSaved()
    ? model() !== savedModel() || key() !== "" || format() !== savedFormat()
    : !canSave());

  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.classification.custom.title")}
      info={t("settings.classification.custom.info")}
      infoTestID={id("section-info")}
      infoPopupTestID={id("section-info-popup")}
    >
      <View class="gap-4">
          <If when={pinned()}>
            <>
              <Text testID={id("pinned")} class={SETTINGS_DESCRIPTION_CLASS}>
                {t("settings.classification.custom.pinned", { url: saved()?.url ?? "", model: savedModel() })}
              </Text>
              <SettingsFieldRow testID={id("format-row")} label={t("settings.classification.custom.format.label")}>
                <Text testID={id("pinned-format")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                  {t(FORMAT_LABEL[savedFormat()])}
                </Text>
              </SettingsFieldRow>
            </>
          </If>
          <If when={!pinned()}>
            <>
              <SettingsFieldRow
                testID={id("format-row")}
                label={t("settings.classification.custom.format.label")}
                info={t("settings.classification.custom.format.info")}
                infoTestID={id("format-info")}
                infoPopupTestID={id("format-info-popup")}
                settingsItem="providers.classification.format"
              >
                <SettingsChipGroup<CustomEndpointFormat>
                  testID={id("format")}
                  value={format()}
                  onChange={changeFormat}
                  accessibilityLabel={t("settings.classification.custom.format.label")}
                  options={[
                    { value: "systemone", label: t(FORMAT_LABEL.systemone), disabled: busy(), testID: id("systemone") },
                    { value: "decisions", label: t(FORMAT_LABEL.decisions), disabled: busy(), testID: id("decisions") },
                  ]}
                />
              </SettingsFieldRow>
              <SettingsFieldRow
                testID={id("url-row")}
                label={t("settings.classification.custom.url.label")}
                info={t("settings.classification.custom.url.info")}
                infoTestID={id("url-info")}
                infoPopupTestID={id("url-info-popup")}
              >
                <EndpointInput
                  type="url"
                  testID={id("url")}
                  value={url()}
                  onChange={url.set}
                  onSubmit={handleSave}
                  placeholder={saved()?.urlRedacted
                    ? `${saved()?.url}?…`
                    : format() === "decisions"
                      ? "https://example.com/v1/decisions"
                      : "https://example.com/v1/systemone"}
                  label={t("settings.classification.custom.url.label")}
                  disabled={busy()}
                />
              </SettingsFieldRow>
              <SettingsFieldRow testID={id("model-row")} label={t("settings.classification.custom.model.label")}>
                <EndpointInput
                  testID={id("model")}
                  value={model()}
                  onChange={model.set}
                  onSubmit={handleSave}
                  placeholder="jev-latest"
                  label={t("settings.classification.custom.model.label")}
                  disabled={busy()}
                />
              </SettingsFieldRow>
              <SettingsFieldRow
                testID={id("key-row")}
                label={t("settings.classification.custom.key.label")}
                info={t("settings.classification.custom.key.info")}
                infoTestID={id("key-info")}
                infoPopupTestID={id("key-info-popup")}
              >
                <EndpointInput
                  type="password"
                  testID={id("key")}
                  value={key()}
                  onChange={key.set}
                  onSubmit={handleSave}
                  placeholder={t(saved()?.keyPresent
                    ? "settings.classification.custom.key.replacePlaceholder"
                    : "settings.classification.custom.key.placeholder")}
                  label={t("settings.classification.custom.key.label")}
                  disabled={busy()}
                />
              </SettingsFieldRow>
              <SettingsFieldRow testID={id("actions-row")} label={null}>
                <Button
                  testID={id("save")}
                  size="sm"
                  variant="outline"
                  class="focus-visible:bg-btn-outline-bg-hover"
                  onPress={handleSave}
                  disabled={busy() || !canSave()}
                  label={t("settings.classification.custom.save")}
                />
                <If when={saved()}>
                  <Button
                    testID={id("remove")}
                    size="sm"
                    variant="ghost"
                    class="focus-visible:bg-btn-ghost-bg-hover"
                    onPress={handleRemove}
                    disabled={busy()}
                    label={t("settings.classification.custom.remove")}
                  />
                </If>
              </SettingsFieldRow>
              <If when={error()}><Text testID={id("error")} class={SETTINGS_DESCRIPTION_CLASS}>{error()}</Text></If>
              <SettingsFieldRow testID={id("test-row")} label={null}>
                <ClassifierTestButton
                  testID={id("test-field")}
                  buttonTestID={id("test")}
                  disabled={testDisabled()}
                  savedCustom={testsSaved()}
                  draft={testsSaved() ? undefined : draftEndpoint}
                  testClassifier={props.testClassifier}
                  directory={props.directory}
                  classifierSourceNames={props.classifierSourceNames}
                />
              </SettingsFieldRow>
            </>
          </If>
      </View>
    </SettingsSection>
  );
}
