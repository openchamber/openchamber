import { effect, openUrl, signal, Text, untracked, View } from "nsh";
import type { KeyEvent } from "nsh";
import { Input } from "nsh/base";
import { FORM_CUSTOM_TEXTAREA_MIN_HEIGHT, getFormCustomTextareaHeight } from "@/components/chat/formTextareaSizing";
import { isRecommendedOption, stripRecommendedMarker } from "@/components/chat/formSerializers";
import { isAnswerableField, toFiniteNumber, valueOf } from "@/components/chat/formCardState";
import type { FormValues } from "@/components/chat/formCardState";
import { dominantTextDirection } from "@/lib/i18n/textDirection";
import type { FormField } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { FormMarkdown } from "./form-markdown";
import { Icon } from "./icon";
import { Radio } from "./radio";

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const FIELD = cx("w-full rounded border border-edge-muted bg-background/50 px-2 py-1 text-foreground focus:border-edge", META);
const TEXTAREA_PADDING = 10;
const FOCUS = "focus-visible:ring-2 focus-visible:ring-interactive-focus-ring";

function AutoGrowTextarea(props: {
  value: string;
  placeholder: string;
  disabled: boolean;
  autoFocus?: boolean;
  onValueChange: (value: string) => void;
  onKeyDown: (event: KeyEvent) => void;
  testID?: string;
}) {
  const localValue = signal(untracked(() => props.value));
  const contentHeight = signal(FORM_CUSTOM_TEXTAREA_MIN_HEIGHT);
  effect(() => {
    const value = props.value;
    untracked(() => localValue.set(value));
  });
  return () => {
    const height = getFormCustomTextareaHeight(contentHeight());
    return (
      <Input
        testID={props.testID}
        multiline
        value={localValue()}
        placeholder={props.placeholder}
        readonly={props.disabled}
        autoFocus={props.autoFocus}
        accessibilityLabel={props.placeholder}
        accessibilityState={{ disabled: props.disabled }}
        scrollbar={contentHeight() > height}
        style={{ height }}
        onContentSizeChange={(event) => contentHeight.set(event.size.height + TEXTAREA_PADDING)}
        onChange={({ value }) => {
          localValue.set(value);
          props.onValueChange(value);
        }}
        onKeyDown={props.onKeyDown}
        class={cx(FIELD, "placeholder:text-muted-foreground", props.disabled && "opacity-60")}
      />
    );
  };
}

export type FormFieldControlProps = {
  field: FormField;
  values: FormValues;
  missing: string[];
  showErrors: boolean;
  isResponding: boolean;
  updateValue: (key: string, patch: Partial<FormValues[string]>) => void;
  onTextKeyDown: (event: KeyEvent) => void;
  testID?: string;
};

type FieldOption = { label: string; value: string; description?: string };

const optionsOf = (field: FormField): FieldOption[] => ("options" in field ? (field.options ?? []) : []);

const parseNumber = (text: string) => {
  const parsed = text.trim() === "" ? null : Number(text);
  return parsed !== null && Number.isFinite(parsed) ? parsed : null;
};

export function FormFieldControl(props: FormFieldControlProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const numberDraft = signal<string | null>(null);

  return () => {
    const field = props.field;
    const value = valueOf(props.values, field.key);
    const isMissing = props.showErrors && props.missing.includes(field.key);
    const label = field.title?.trim() || field.key;
    const options = optionsOf(field);
    const dir = dominantTextDirection(label, field.description, ...options.flatMap((option) => [option.label, option.description]));
    const update = props.updateValue;
    const responding = props.isResponding;
    const numberText = numberDraft() ?? (value.number === null || value.number === undefined ? "" : String(value.number));

    return (
      <View testID={props.testID} class="px-1.5 py-1" style={dir ? { direction: dir } : undefined}>
        <View class="flex-row items-baseline gap-1.5">
          <Text class={cx("font-medium", META, isMissing ? "text-status-error" : "text-foreground")}>{label}</Text>
          {isAnswerableField(field) && field.required ? <Text class={cx("text-muted-foreground", MICRO)}>{t("chat.formCard.required")}</Text> : null}
        </View>
        {field.description ? <FormMarkdown content={field.description} size="micro" className="mb-1 text-muted-foreground" /> : null}

        {field.type === "external" ? (
          <View
            testID={part("link")}
            role="link"
            accessibilityLabel={t("chat.formCard.openLink")}
            onPress={() => void openUrl(field.url).catch(() => undefined)}
            class={cx("w-fit self-start flex-row items-center gap-1 rounded text-primary hover:underline", FOCUS)}
          >
            <Icon name="external-link" class="h-3 w-3" />
            <Text class={META}>{t("chat.formCard.openLink")}</Text>
          </View>
        ) : null}

        {field.type === "boolean" ? (
          <View
            testID={part("boolean")}
            role="checkbox"
            accessibilityState={{ checked: value.boolean, disabled: responding }}
            disabled={responding}
            onPress={() => update(field.key, { boolean: !value.boolean })}
            class={cx("w-fit self-start flex-row items-center gap-2 rounded px-1 py-1 transition-colors hover:bg-interactive-hover/30", FOCUS)}
          >
            <Checkbox checked={value.boolean} onChange={() => update(field.key, { boolean: !value.boolean })} disabled={responding} />
            <Text class={cx("text-foreground/80", META)}>{t("chat.formCard.yes")}</Text>
          </View>
        ) : null}

        {field.type === "number" || field.type === "integer" ? (
          <Input
            testID={part("number")}
            keyboardType={field.type === "integer" ? "number-pad" : "decimal-pad"}
            value={numberText}
            readonly={responding}
            accessibilityLabel={label}
            accessibilityState={{ disabled: responding }}
            accessibilityValue={{
              min: toFiniteNumber(field.minimum) ?? undefined,
              max: toFiniteNumber(field.maximum) ?? undefined,
            }}
            onChange={({ value: text }) => {
              numberDraft.set(text);
              update(field.key, { number: parseNumber(text) });
            }}
            onBlur={() => numberDraft.set(null)}
            class={FIELD}
          />
        ) : null}

        {(field.type === "string" || field.type === "multiselect") && options.length > 0 ? (
          <View class="gap-0.5">
            {options.map((option, index) => {
              const multiple = field.type === "multiselect";
              const selected = !value.custom || multiple ? value.selected.includes(option.value) : false;
              const toggle = () => {
                if (multiple) {
                  const next = value.selected.includes(option.value) ? value.selected.filter((entry) => entry !== option.value) : [...value.selected, option.value];
                  update(field.key, { selected: next });
                  return;
                }
                update(field.key, { selected: [option.value], custom: false });
              };
              return (
                <View
                  testID={part(`option-${index}`)}
                  role={multiple ? "checkbox" : "radio"}
                  accessibilityLabel={stripRecommendedMarker(option.label)}
                  accessibilityState={{ checked: selected, disabled: responding }}
                  disabled={responding}
                  onPress={toggle}
                  class={cx(
                    "w-full rounded px-1.5 py-1 transition-colors hover:bg-interactive-hover/30",
                    FOCUS,
                    selected && "bg-interactive-selection/20",
                    responding && "opacity-60",
                  )}
                >
                  <View class="flex-row items-center gap-2">
                    {multiple ? (
                      <Checkbox checked={selected} onChange={toggle} disabled={responding} />
                    ) : (
                      <Radio checked={selected} onChange={toggle} disabled={responding} />
                    )}
                    <Text class={cx("min-w-0 shrink break-all", META, selected ? "font-medium text-foreground" : "text-foreground/80")}>
                      {stripRecommendedMarker(option.label)}
                    </Text>
                    {isRecommendedOption(option.label) ? <Text class={cx("shrink-0 text-primary/80", MICRO)}>{t("chat.questionCard.recommended")}</Text> : null}
                  </View>
                  {option.description ? <Text class={cx("break-words ps-[22px] text-muted-foreground", MICRO)}>{option.description}</Text> : null}
                </View>
              );
            })}

            {field.custom ? (
              <>
                <View
                  testID={part("other")}
                  role="radio"
                  accessibilityLabel={t("chat.formCard.other")}
                  accessibilityState={{ checked: value.custom, disabled: responding }}
                  disabled={responding}
                  onPress={() => update(field.key, { custom: true, selected: field.type === "multiselect" ? value.selected : [] })}
                  class={cx("w-full rounded px-1.5 py-1 transition-colors hover:bg-interactive-hover/30", FOCUS, value.custom && "bg-interactive-selection/20")}
                >
                  <View class="flex-row items-center gap-2">
                    <Icon name="edit" class={cx("h-3.5 w-3.5", value.custom ? "text-primary" : "text-muted-foreground")} />
                    <Text class={cx(META, value.custom ? "font-medium text-foreground" : "text-muted-foreground")}>{t("chat.formCard.other")}</Text>
                  </View>
                </View>
                {value.custom ? (
                  <View class="ps-6 pe-1 pt-0.5">
                    <AutoGrowTextarea
                      testID={part("text")}
                      value={value.text}
                      placeholder={t("chat.formCard.yourAnswer")}
                      disabled={responding}
                      autoFocus
                      onValueChange={(next) => update(field.key, { text: next })}
                      onKeyDown={props.onTextKeyDown}
                    />
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}

        {field.type === "string" && options.length === 0 ? (
          <AutoGrowTextarea
            testID={part("text")}
            value={value.text}
            placeholder={field.placeholder ?? t("chat.formCard.yourAnswer")}
            disabled={responding}
            onValueChange={(next) => update(field.key, { text: next })}
            onKeyDown={props.onTextKeyDown}
          />
        ) : null}
      </View>
    );
  };
}
