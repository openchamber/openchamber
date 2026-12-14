import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ModelFieldErrors, ModelRow } from "@/components/sections/providers/custom-provider-form";
import { MODEL_CAPABILITIES } from "@/components/sections/providers/model-capabilities";
import type { ModelPriceField } from "@/components/sections/providers/model-numbers";
import { formatGoalTokens } from "@/lib/sessionGoalMetadata";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { SettingsInfoHint } from "./settings-info-hint";
import {
  SETTINGS_FIELD_LABEL_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SettingsCheckboxRow,
} from "./settings-section";

export type ModelTextField = "id" | "name" | "variants" | "contextWindow" | "maxOutputTokens" | ModelPriceField;
export type ModelCapabilityList = "inputCapabilities" | "outputCapabilities";

export type CustomProviderModelRowProps = {
  model: ModelRow;
  errors?: ModelFieldErrors;
  expanded: boolean;
  onToggle: () => void;
  onChange: (key: ModelTextField, value: string) => void;
  onToggleCapability: (target: ModelCapabilityList, capability: string) => void;
  onToolsChange: (tools: boolean) => void;
  onImageGenerationChange: (imageGeneration: boolean) => void;
  onRemove?: () => void;
  testID?: string;
};

const PRICE_FIELDS = [
  { field: "inputPrice", labelKey: "settings.providers.page.custom.models.inputPrice" },
  { field: "outputPrice", labelKey: "settings.providers.page.custom.models.outputPrice" },
  { field: "cacheReadPrice", labelKey: "settings.providers.page.custom.models.cacheReadPrice" },
  { field: "cacheWritePrice", labelKey: "settings.providers.page.custom.models.cacheWritePrice" },
] as const;

const CAPABILITY_LISTS = ["inputCapabilities", "outputCapabilities"] as const;

const META = "text-[12.5px] leading-[18px]";
const FIELD_INPUT = "mt-1 h-8 rounded-md px-3";
const MONO_INPUT = "font-mono text-[12px]";

const positive = (value: string): number | null => {
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

function Grid(props: { children: JSX.Element[] }) {
  return <View class="grid grid-cols-1 gap-2 @xl:grid-cols-2">{props.children}</View>;
}

export function CustomProviderModelRow(props: CustomProviderModelRowProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const id = () => props.model.id.trim();
  const name = () => props.model.name.trim();
  const title = () => name() || id() || t("settings.providers.page.custom.models.untitled");
  const summary = () => {
    const { model } = props;
    const context = positive(model.contextWindow);
    const output = positive(model.maxOutputTokens);
    const extraInputs = model.inputCapabilities.filter((capability) => capability !== "text");
    return [
      context ? t("settings.providers.page.custom.discovery.contextValue", { value: formatGoalTokens(context) }) : null,
      output ? t("settings.providers.page.custom.discovery.outputValue", { value: formatGoalTokens(output) }) : null,
      extraInputs.length > 0 ? extraInputs.join(", ") : null,
      model.tools ? null : t("settings.providers.page.custom.models.toolsOff"),
    ].filter(Boolean).join(" · ");
  };

  const fieldError = (field: string, message?: string) =>
    message ? <Text testID={part(`error-${field}`)} class={`mt-1 ${META} text-status-error`}>{message}</Text> : null;

  const field = (key: ModelTextField, label: string, options: { placeholder?: string; mono?: boolean; error?: string; invalid?: boolean }) => (
    <View testID={part(`field-${key}`)}>
      <Text class={SETTINGS_FIELD_LABEL_CLASS}>{label}</Text>
      <Input
        testID={part(`input-${key}`)}
        value={props.model[key]}
        onChange={(value) => props.onChange(key, value)}
        placeholder={options.placeholder}
        class={FIELD_INPUT}
        inputClass={options.mono ? MONO_INPUT : undefined}
        invalid={options.invalid}
        label={label}
      />
      {fieldError(key, options.error)}
    </View>
  );

  return (
    <View
      testID={props.testID}
      class="border-b border-edge last:border-b-0"
    >
      <View class="flex-row items-center gap-1 py-1">
        <View
          testID={part("toggle")}
          role="button"
          accessibilityLabel={[title(), name() && id() && name() !== id() ? id() : "", summary()].filter(Boolean).join(" ")}
          accessibilityState={{ expanded: props.expanded }}
          onPress={props.onToggle}
          class="min-w-0 flex-1 flex-row items-center gap-2 rounded-md px-1 py-1.5 hover:bg-interactive-hover focus-visible:ring-1 focus-visible:ring-interactive-focus-ring"
        >
          <Icon
            name="arrow-right-s"
            class={cx("size-4 shrink-0 text-muted-foreground transition-transform", props.expanded && "rotate-90 rtl:-rotate-90")}
          />
          <View class="min-w-0 flex-1">
            <View class="min-w-0 flex-row items-baseline gap-2">
              <Text
                testID={part("title")}
                class={cx("truncate", SETTINGS_FIELD_LABEL_CLASS, !name() && !id() && "text-muted-foreground")}
              >
                {title()}
              </Text>
              {name() && id() && name() !== id() ? (
                <Text testID={part("id")} class="truncate font-mono text-[12px] leading-[16px] text-muted-foreground">{id()}</Text>
              ) : null}
            </View>
            {summary() ? <Text testID={part("summary")} class={cx("truncate", SETTINGS_HELPER_CLASS)}>{summary()}</Text> : null}
          </View>
        </View>
        {props.onRemove ? (
          <Button
            testID={part("remove")}
            variant="ghost"
            size="icon"
            class={SETTINGS_ICON_BUTTON_CLASS}
            onPress={props.onRemove}
            accessibilityLabel={t("settings.providers.page.custom.models.remove")}
          >
            <Icon name="delete-bin" class="size-4" />
          </Button>
        ) : null}
      </View>

      {props.expanded ? (
        <View testID={part("editor")} class="gap-3 pb-4 ps-7 pe-1 pt-1">
          <Grid>
            {[
              field("id", t("settings.providers.page.custom.models.idLabel"), {
                placeholder: t("settings.providers.page.custom.models.idPlaceholder"),
                mono: true,
                error: props.errors?.id,
                invalid: Boolean(props.errors?.id),
              }),
              field("name", t("settings.providers.page.custom.models.nameLabel"), {
                placeholder: t("settings.providers.page.custom.models.namePlaceholder"),
                error: props.errors?.name,
                invalid: Boolean(props.errors?.name),
              }),
            ]}
          </Grid>

          <Grid>
            {[
              field("contextWindow", t("settings.providers.page.custom.models.contextWindow"), {
                placeholder: "128000",
                mono: true,
                error: props.errors?.contextWindow,
                invalid: Boolean(props.errors?.contextWindow),
              }),
              field("maxOutputTokens", t("settings.providers.page.custom.models.maxOutputTokens"), {
                placeholder: "16384",
                mono: true,
                error: props.errors?.maxOutputTokens,
                invalid: Boolean(props.errors?.maxOutputTokens),
              }),
            ]}
          </Grid>

          <View class="gap-1">
            <View class="flex-row items-center gap-1">
              <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.providers.page.custom.models.prices")}</Text>
              <SettingsInfoHint testID={part("prices-info")}>{t("settings.providers.page.custom.models.pricesInfo")}</SettingsInfoHint>
            </View>
            <Grid>
              {PRICE_FIELDS.map(({ field: key, labelKey }) =>
                field(key, t(labelKey), { mono: true, error: props.errors?.[key], invalid: Boolean(props.errors?.[key]) }),
              )}
            </Grid>
          </View>

          <View testID={part("field-variants")}>
            <View class="flex-row items-center gap-1">
              <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.providers.page.custom.models.variantsLabel")}</Text>
              <SettingsInfoHint testID={part("variants-info")}>{t("settings.providers.page.custom.models.variantsInfo")}</SettingsInfoHint>
            </View>
            <Input
              testID={part("input-variants")}
              value={props.model.variants}
              onChange={(value) => props.onChange("variants", value)}
              placeholder={t("settings.providers.page.custom.models.variantsPlaceholder")}
              class={FIELD_INPUT}
              inputClass={MONO_INPUT}
              label={t("settings.providers.page.custom.models.variantsLabel")}
            />
          </View>

          {CAPABILITY_LISTS.map((target) => (
            <View testID={part(target)} class="gap-1">
              <Text class={SETTINGS_FIELD_LABEL_CLASS}>
                {target === "inputCapabilities"
                  ? t("settings.providers.page.custom.models.inputCapabilities")
                  : t("settings.providers.page.custom.models.outputCapabilities")}
              </Text>
              <View class="flex-row flex-wrap gap-x-4 gap-y-1">
                {MODEL_CAPABILITIES.map((capability) => (
                  <SettingsCheckboxRow
                    testID={part(`${target}-${capability}`)}
                    checked={props.model[target].includes(capability)}
                    onChange={() => props.onToggleCapability(target, capability)}
                    label={capability}
                    ariaLabel={capability}
                  />
                ))}
              </View>
            </View>
          ))}

          <SettingsCheckboxRow
            testID={part("image-generation")}
            checked={props.model.type === "image"}
            onChange={props.onImageGenerationChange}
            label={t("settings.providers.page.custom.models.imageGeneration")}
            ariaLabel={t("settings.providers.page.custom.models.imageGeneration")}
          />

          <SettingsCheckboxRow
            testID={part("tools")}
            checked={props.model.tools}
            onChange={props.onToolsChange}
            label={t("settings.providers.page.custom.models.tools")}
            ariaLabel={t("settings.providers.page.custom.models.tools")}
          />

          {props.model.metadataSource === "models.dev" || props.model.metadataSource === "provider-api" ? (
            <Text testID={part("source")} class={SETTINGS_HELPER_CLASS}>
              {props.model.metadataSource === "models.dev"
                ? t("settings.providers.page.custom.discovery.source.models.dev")
                : t("settings.providers.page.custom.discovery.source.provider-api")}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
