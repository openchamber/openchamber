import { computed, openUrl, signal, Text, untracked, View } from "nsh";

import { fieldLabel, visibleFields } from "@/components/sections/providers/provider-oauth";
import type { FormField, FormValue } from "@/lib/opencode/model";

import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Input } from "./input/input";
import { Select } from "./select";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS } from "./settings-section";
import { t } from "../lib/i18n";

const TYPED_VALUE = "\u0000typed";

export type ProviderFormFieldsProps = {
  fields: readonly FormField[];
  values: Record<string, FormValue>;
  onChange: (key: string, value: FormValue) => void;
  visibleFields?: (fields: readonly FormField[], values: Record<string, FormValue>) => FormField[];
  fieldLabel?: (field: FormField) => string;
  onOpenExternalUrl?: (url: string) => void;
  testID?: string;
};

const stringValue = (raw: FormValue | undefined): string => (Object(raw) instanceof String ? String(raw) : "");

export function ProviderFormFields(props: ProviderFormFieldsProps) {
  const typedFieldKeys = signal<ReadonlySet<string>>(new Set());
  const label = (field: FormField) => (props.fieldLabel ?? fieldLabel)(field);
  const shown = computed(() => (props.visibleFields ?? visibleFields)(props.fields, props.values));
  const partID = (field: FormField, part?: string) =>
    props.testID ? `${props.testID}-${field.key}${part ? `-${part}` : ""}` : undefined;

  const setTyping = (key: string, next: boolean) => {
    const keys = new Set(untracked(typedFieldKeys));
    if (next) keys.add(key);
    else keys.delete(key);
    typedFieldKeys.set(keys);
  };

  const openExternal = (url: string) => {
    if (props.onOpenExternalUrl) props.onOpenExternalUrl(url);
    else void openUrl(url).catch(() => undefined);
  };

  const renderField = (field: () => FormField) => {
    const first = untracked(field);
    const fieldLabelText = (
      <Text testID={partID(first, "label")} class="text-[13.5px] leading-[20px] text-foreground">
        {label(field())}
      </Text>
    );
    if (first.type === "external") {
      return (
        <View testID={partID(first)} class="items-start gap-1.5">
          {fieldLabelText}
          <Button testID={partID(first, "open")} variant="outline" size="xs" class="font-normal" onPress={() => {
            const current = field();
            if (current.type === "external") openExternal(current.url);
          }}>
            <Text>{t("settings.providers.page.actions.open")}</Text>
          </Button>
        </View>
      );
    }

    const raw = () => props.values[first.key];
    const value = () => stringValue(raw());
    const setValue = (next: FormValue) => props.onChange(first.key, next);
    const options = () => {
      const current = field();
      return current.type === "string" || current.type === "multiselect" ? current.options ?? [] : [];
    };
    const acceptsTyped = () => {
      const current = field();
      return current.type === "string" && current.custom === true;
    };
    const placeholder = () => {
      const current = field();
      return current.type === "string" ? current.placeholder : undefined;
    };
    const typing = () => acceptsTyped() && typedFieldKeys().has(first.key);
    const other = () => t("settings.providers.page.auth.field.other");

    return (
      <View testID={partID(first)} class="gap-1.5">
        {fieldLabelText}
        <If when={field().description}>
          <Text testID={partID(first, "description")} class="text-[12.5px] leading-[18px] text-muted-foreground">
            {field().description ?? ""}
          </Text>
        </If>
        <If when={options().length > 0}>
          <Select
            testID={partID(first, "select")}
            label={label(field())}
            value={typing() ? TYPED_VALUE : value()}
            triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
            options={[
              ...options().map((option) => ({
                value: option.value,
                title: option.description ? `${option.label} · ${option.description}` : option.label,
              })),
              ...(acceptsTyped() ? [{ value: TYPED_VALUE, title: other() }] : []),
            ]}
            renderValue={(option) => (
              <Text>{option?.value === TYPED_VALUE ? other() : (options().find((entry) => entry.value === option?.value)?.label ?? "")}</Text>
            )}
            onValueChange={(next) => {
              if (next === TYPED_VALUE) {
                setTyping(first.key, true);
                setValue("");
                return;
              }
              setTyping(first.key, false);
              setValue(next);
            }}
          />
          <If when={typing()}>
            <Input
              testID={partID(first, "other")}
              value={value()}
              onChange={setValue}
              placeholder={placeholder() ?? t("settings.providers.page.auth.field.otherPlaceholder")}
              label={label(field())}
              class="max-w-[384px]"
              inputClass="text-xs"
              autoFocus
            />
          </If>
        </If>
        <If when={options().length === 0 && first.type === "boolean"}>
          <Checkbox testID={partID(first, "checkbox")} checked={raw() === true} onChange={setValue} ariaLabel={label(field())} class="self-start" />
        </If>
        <If when={options().length === 0 && first.type !== "boolean"}>
          <Input
            testID={partID(first, "input")}
            value={value()}
            onChange={setValue}
            placeholder={placeholder()}
            label={label(field())}
            class="max-w-[384px]"
            inputClass="text-xs"
          />
        </If>
      </View>
    );
  };

  return <Each of={shown()} key={(field) => field.key}>{(field) => renderField(field)}</Each>;
}
