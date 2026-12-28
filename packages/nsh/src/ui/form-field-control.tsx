import { effect, keymap, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { FORM_CUSTOM_TEXTAREA_MIN_HEIGHT, getFormCustomTextareaHeight } from "@/components/chat/formTextareaSizing";
import { isRecommendedOption, stripRecommendedMarker } from "@/components/chat/formSerializers";
import { isAnswerableField, toFiniteNumber, valueOf } from "@/components/chat/formCardState";
import type { FormValues } from "@/components/chat/formCardState";
import { dominantTextDirection } from "@/lib/i18n/textDirection";
import type { FormField } from "@/lib/opencode/model";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { FormMarkdown } from "./form-markdown";
import { Icon } from "./icon";
import { Radio } from "./radio";
import { scaled } from "./root-size";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const FIELD = cx("w-full max-[1025px]:pointer-coarse:min-h-9 rounded border border-edge-muted bg-background/50 px-2 py-1 text-foreground focus:border-edge", META);
const TEXTAREA_PADDING = 10;
const FOCUS = "focus-visible:ring-2 focus-visible:ring-interactive-focus-ring";

function bindShortcutEnter(active: () => boolean, run: () => void) {
  effect(() => {
    if (!active()) return;
    return keymap.bind({ "ctrl+enter": run, "cmd+enter": run, "ctrl+cmd+enter": run }, { when: "always", forFocus: true });
  });
}

function AutoGrowTextarea(props: {
  value: string;
  placeholder: string;
  disabled: boolean;
  autoFocus?: boolean;
  onValueChange: (value: string) => void;
  enterSends: boolean;
  onEnter: (shortcut: boolean) => void;
  testID?: string;
}) {
  const focused = signal(false);
  bindShortcutEnter(focused, () => props.onEnter(true));
  const localValue = signal(untracked(() => props.value));
  const contentHeight = signal(FORM_CUSTOM_TEXTAREA_MIN_HEIGHT);
  effect(() => {
    const value = props.value;
    untracked(() => localValue.set(value));
  });
  const height = () => getFormCustomTextareaHeight(contentHeight());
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
      scrollbar={contentHeight() > height()}
      style={{ height: height() }}
      onContentSizeChange={(event) => contentHeight.set(event.size.height + scaled(TEXTAREA_PADDING))}
      onChange={({ value }) => {
        localValue.set(value);
        props.onValueChange(value);
      }}
      submitBehavior={props.enterSends ? "submit" : "newline"}
      onSubmit={() => props.onEnter(false)}
      onFocus={() => focused.set(true)}
      onBlur={() => focused.set(false)}
      class={cx(FIELD, "mb-1.5 placeholder:text-muted-foreground", props.disabled && "opacity-60")}
    />
  );
}

export type FormFieldControlProps = {
  field: FormField;
  values: FormValues;
  missing: string[];
  showErrors: boolean;
  isResponding: boolean;
  updateValue: (key: string, patch: Partial<FormValues[string]>) => void;
  enterSends: boolean;
  onTextEnter: (shortcut: boolean) => void;
  onNumberShortcutEnter?: () => void;
  testID?: string;
};

type FieldOption = { label: string; value: string; description?: string };

const optionsOf = (field: FormField): FieldOption[] => ("options" in field ? (field.options ?? []) : []);

const parseNumber = (text: string) => {
  const parsed = text.trim() === "" ? null : Number(text);
  return parsed !== null && Number.isFinite(parsed) ? parsed : null;
};

function OptionRow(props: {
  option: FieldOption;
  multiple: boolean;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={stripRecommendedMarker(props.option.label)}
      accessibilityState={{ pressed: props.selected, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onToggle}
      class={cx(
        "w-full rounded px-1.5 py-1 max-[1025px]:pointer-coarse:min-h-9 justify-center transition-colors hover:bg-interactive-hover/30",
        FOCUS,
        props.selected && "bg-interactive-selection/20",
        props.disabled && "opacity-60",
      )}
    >
      <View class="flex-row items-center gap-2">
        {props.multiple
          ? <Checkbox checked={props.selected} onChange={props.onToggle} disabled={props.disabled} />
          : <Radio checked={props.selected} onChange={props.onToggle} disabled={props.disabled} deselectable />}
        <Text class={cx("min-w-0 shrink break-all", META, props.selected ? "font-medium text-foreground" : "text-foreground/80")}>
          {stripRecommendedMarker(props.option.label)}
        </Text>
        <If when={isRecommendedOption(props.option.label)}>
          <Text class={cx("shrink-0 text-primary/80", MICRO)}>{t("chat.questionCard.recommended")}</Text>
        </If>
      </View>
      <If when={props.option.description}>
        <Text class={cx("break-words ps-[22px] text-muted-foreground", MICRO)}>{props.option.description}</Text>
      </If>
    </View>
  );
}

export function FormFieldControl(props: FormFieldControlProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const numberDraft = signal<string | null>(null);
  const numberFocused = signal(false);
  bindShortcutEnter(() => numberFocused() && props.onNumberShortcutEnter !== undefined, () => props.onNumberShortcutEnter?.());
  const field = () => props.field;
  const value = () => valueOf(props.values, field().key);
  const update = (patch: Partial<FormValues[string]>) => props.updateValue(field().key, patch);
  const isMissing = () => props.showErrors && props.missing.includes(field().key);
  const label = () => field().title?.trim() || field().key;
  const options = () => optionsOf(field());
  const dir = () => dominantTextDirection(label(), field().description, ...options().flatMap((option) => [option.label, option.description]));
  const required = () => {
    const current = field();
    return isAnswerableField(current) && current.required === true;
  };
  const link = () => {
    const current = field();
    return current.type === "external" ? current.url : null;
  };
  const numeric = () => {
    const current = field();
    return current.type === "number" || current.type === "integer" ? current : null;
  };
  const numberText = () => {
    const number = value().number;
    return numberDraft() ?? (number === null || number === undefined ? "" : String(number));
  };
  const multiple = () => field().type === "multiselect";
  const choices = () => (field().type === "string" || multiple()) && options().length > 0;
  const custom = () => {
    const current = field();
    return (current.type === "string" || current.type === "multiselect") && current.custom === true;
  };
  const plainText = () => field().type === "string" && options().length === 0;
  const placeholder = () => {
    const current = field();
    return (current.type === "string" ? current.placeholder : undefined) ?? t("chat.formCard.yourAnswer");
  };
  const isSelected = (option: FieldOption) => (!value().custom || multiple()) && value().selected.includes(option.value);
  const toggle = (option: FieldOption) => {
    if (!multiple()) return update(isSelected(option) ? { selected: [] } : { selected: [option.value], custom: false });
    const selected = value().selected;
    update({ selected: selected.includes(option.value) ? selected.filter((entry) => entry !== option.value) : [...selected, option.value] });
  };

  return (
    <View testID={props.testID} class="px-1.5 py-1" style={{ direction: dir() }}>
      <View class="flex-row items-baseline gap-1.5">
        <Text class={cx("min-w-0 shrink font-medium", META, isMissing() ? "text-status-error" : "text-foreground")}>{label()}</Text>
        <If when={required()}>
          <Text class={cx("shrink-0 text-muted-foreground", MICRO)}>{t("chat.formCard.required")}</Text>
        </If>
      </View>
      <If when={field().description}>
        {(description) => <FormMarkdown content={description()} size="micro" className="mb-1 text-muted-foreground" />}
      </If>

      <If when={link()}>
        {(url) => (
          <View class="min-h-6 justify-center">
            <View
              testID={part("link")}
              role="link"
              accessibilityLabel={t("chat.formCard.openLink")}
              onPress={() => void openUrl(url()).catch(() => undefined)}
              class={cx("w-fit self-start flex-row items-center gap-1 rounded text-primary hover:underline", FOCUS)}
            >
              <Icon name="external-link" class="h-3 w-3" />
              <Text class={META}>{t("chat.formCard.openLink")}</Text>
            </View>
          </View>
        )}
      </If>

      <If when={field().type === "boolean"}>
        <View
          testID={part("boolean")}
          role="checkbox"
          accessibilityState={{ checked: value().boolean, disabled: props.isResponding }}
          disabled={props.isResponding}
          onPress={() => update({ boolean: !value().boolean })}
          class={cx("w-fit self-start flex-row items-center gap-2 rounded px-1 py-1 max-[1025px]:pointer-coarse:min-h-9 transition-colors hover:bg-interactive-hover/30", FOCUS)}
        >
          <Checkbox checked={value().boolean} onChange={() => update({ boolean: !value().boolean })} disabled={props.isResponding} />
          <Text class={cx("text-foreground/80", META)}>{t("chat.formCard.yes")}</Text>
        </View>
      </If>

      <If when={numeric()}>
        {(number) => (
          <Input
            testID={part("number")}
            keyboardType={number().type === "integer" ? "number-pad" : "decimal-pad"}
            value={numberText()}
            readonly={props.isResponding}
            accessibilityLabel={label()}
            accessibilityState={{ disabled: props.isResponding }}
            accessibilityValue={{
              min: toFiniteNumber(number().minimum) ?? undefined,
              max: toFiniteNumber(number().maximum) ?? undefined,
            }}
            onChange={({ value: text }) => {
              numberDraft.set(text);
              update({ number: parseNumber(text) });
            }}
            submitBehavior="submit"
            onFocus={() => numberFocused.set(true)}
            onBlur={() => {
              numberFocused.set(false);
              numberDraft.set(null);
            }}
            class={FIELD}
          />
        )}
      </If>

      <If when={choices()}>
        <View class="gap-0.5">
          <Each of={options()} key={(option) => option.value}>
            {(option, index) => (
              <View class={multiple() ? "" : "min-h-7 justify-end"}>
                <OptionRow
                  testID={part(`option-${index()}`)}
                  option={option()}
                  multiple={multiple()}
                  selected={isSelected(option())}
                  disabled={props.isResponding}
                  onToggle={() => toggle(option())}
                />
              </View>
            )}
          </Each>
          <If when={custom()}>
            <View
              testID={part("other")}
              role="button"
              accessibilityLabel={t("chat.formCard.other")}
              accessibilityState={{ pressed: value().custom, disabled: props.isResponding }}
              disabled={props.isResponding}
              onPress={() => update({ custom: true, selected: multiple() ? value().selected : [] })}
              class={cx("w-full rounded px-1.5 py-1 max-[1025px]:pointer-coarse:min-h-9 justify-center transition-colors hover:bg-interactive-hover/30", FOCUS, value().custom && "bg-interactive-selection/20")}
            >
              <View class="flex-row items-center gap-2">
                <Icon name="edit" class={cx("h-3.5 w-3.5", value().custom ? "text-primary" : "text-muted-foreground")} />
                <Text class={cx(META, value().custom ? "font-medium text-foreground" : "text-muted-foreground")}>{t("chat.formCard.other")}</Text>
              </View>
            </View>
            <If when={value().custom}>
              <View class="ps-6 pe-1 pt-0.5">
                <AutoGrowTextarea
                  testID={part("text")}
                  value={value().text}
                  placeholder={t("chat.formCard.yourAnswer")}
                  disabled={props.isResponding}
                  autoFocus
                  onValueChange={(next) => update({ text: next })}
                  enterSends={props.enterSends}
                  onEnter={(shortcut) => props.onTextEnter(shortcut)}
                />
              </View>
            </If>
          </If>
        </View>
      </If>

      <If when={plainText()}>
        <AutoGrowTextarea
          testID={part("text")}
          value={value().text}
          placeholder={placeholder()}
          disabled={props.isResponding}
          onValueChange={(next) => update({ text: next })}
          enterSends={props.enterSends}
          onEnter={(shortcut) => props.onTextEnter(shortcut)}
        />
      </If>
    </View>
  );
}
