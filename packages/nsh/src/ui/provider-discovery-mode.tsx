import { signal, untracked } from "nsh";

import type { CustomProviderFormState } from "@/components/sections/providers/custom-provider-form";

import { t } from "../lib/i18n";
import { SettingsChipGroup, SettingsStackedField } from "./settings-section";

type Discovery = NonNullable<CustomProviderFormState["discovery"]>;

export type ProviderDiscoveryModeProps = {
  discovery: Discovery | null | undefined;
  disabled: boolean;
  onChange: (value: Discovery | null) => void;
  testID?: string;
};

export function ProviderDiscoveryMode(props: ProviderDiscoveryModeProps) {
  const previous = signal<Discovery>({ format: "openai" });
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const mode = () => t("settings.providers.page.custom.discovery.mode");
  const format = () => t("settings.providers.page.custom.discovery.format");
  return (
    <>
      <SettingsStackedField testID={id("mode-field")} label={mode()} info={t("settings.providers.page.custom.discovery.autoInfo")}>
        <SettingsChipGroup
          testID={id("mode")}
          accessibilityLabel={mode()}
          value={props.discovery ? "automatic" : "manual"}
          options={[
            { value: "automatic", label: t("settings.providers.page.custom.discovery.automatic"), disabled: props.disabled },
            { value: "manual", label: t("settings.providers.page.custom.discovery.manual"), disabled: props.disabled },
          ]}
          onChange={(value) => {
            const current = untracked(() => props.discovery);
            if (value === "manual" && current) {
              previous.set(current);
              props.onChange(null);
            } else if (value === "automatic" && !current) {
              props.onChange(untracked(previous));
            }
          }}
        />
      </SettingsStackedField>
      <If when={props.discovery}>
        <SettingsStackedField testID={id("format-field")} label={format()}>
          <SettingsChipGroup<Discovery["format"]>
            testID={id("format")}
            accessibilityLabel={format()}
            value={props.discovery?.format ?? "openai"}
            options={[
              { value: "openai", label: "OpenAI", disabled: props.disabled },
              { value: "openrouter", label: "OpenRouter", disabled: props.disabled },
              { value: "litellm", label: "LiteLLM", disabled: props.disabled },
            ]}
            onChange={(value) => {
              const current = untracked(() => props.discovery);
              if (current) props.onChange({ ...current, format: value });
            }}
          />
        </SettingsStackedField>
      </If>
    </>
  );
}
