import { openUrl, signal, Text, untracked, View } from "nsh";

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
  const label = (field: FormField) => (props.fieldLabel ? props.fieldLabel(field) : field.title ?? field.key);
  const shown = () => (props.visibleFields ? props.visibleFields(props.fields, props.values) : [...props.fields]);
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

  const fieldLabelText = (field: FormField) => (
    <Text testID={partID(field, "label")} class="text-[13.5px] leading-[20px] text-foreground">
      {label(field)}
    </Text>
  );

  const renderField = (field: FormField) => {
    if (field.type === "external") {
      return (
        <View testID={partID(field)} class="items-start gap-1.5">
          {fieldLabelText(field)}
          <Button testID={partID(field, "open")} variant="outline" size="xs" class="font-normal" onPress={() => openExternal(field.url)}>
            <Text>{t("settings.providers.page.actions.open")}</Text>
          </Button>
        </View>
      );
    }

    const raw = props.values[field.key];
    const value = stringValue(raw);
    const setValue = (next: FormValue) => props.onChange(field.key, next);
    const options = field.type === "string" || field.type === "multiselect" ? field.options ?? [] : [];
    const acceptsTyped = field.type === "string" && field.custom === true;
    const typing = acceptsTyped && typedFieldKeys().has(field.key);
    const other = t("settings.providers.page.auth.field.other");

    const control = () => {
      if (options.length > 0) {
        return (
          <>
            <Select
              testID={partID(field, "select")}
              label={label(field)}
              value={typing ? TYPED_VALUE : value}
              triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
              options={[
                ...options.map((option) => ({
                  value: option.value,
                  title: option.description ? `${option.label} · ${option.description}` : option.label,
                })),
                ...(acceptsTyped ? [{ value: TYPED_VALUE, title: other }] : []),
              ]}
              renderValue={(option) => (
                <Text>{option?.value === TYPED_VALUE ? other : (options.find((entry) => entry.value === option?.value)?.label ?? "")}</Text>
              )}
              onValueChange={(next) => {
                if (next === TYPED_VALUE) {
                  setTyping(field.key, true);
                  setValue("");
                  return;
                }
                setTyping(field.key, false);
                setValue(next);
              }}
            />
            {typing ? (
              <Input
                testID={partID(field, "other")}
                value={value}
                onChange={setValue}
                placeholder={(field.type === "string" ? field.placeholder : undefined) ?? t("settings.providers.page.auth.field.otherPlaceholder")}
                label={label(field)}
                class="max-w-[384px]"
                inputClass="text-xs"
                autoFocus
              />
            ) : null}
          </>
        );
      }
      if (field.type === "boolean") {
        return <Checkbox testID={partID(field, "checkbox")} checked={raw === true} onChange={setValue} ariaLabel={label(field)} class="self-start" />;
      }
      return (
        <Input
          testID={partID(field, "input")}
          value={value}
          onChange={setValue}
          placeholder={field.type === "string" ? field.placeholder : undefined}
          label={label(field)}
          class="max-w-[384px]"
          inputClass="text-xs"
        />
      );
    };

    return (
      <View testID={partID(field)} class="gap-1.5">
        {fieldLabelText(field)}
        {field.description ? (
          <Text testID={partID(field, "description")} class="text-[12.5px] leading-[18px] text-muted-foreground">
            {field.description}
          </Text>
        ) : null}
        {control()}
      </View>
    );
  };

  return () => <>{shown().map(renderField)}</>;
}
