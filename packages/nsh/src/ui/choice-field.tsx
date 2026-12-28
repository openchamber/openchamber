import { computed, signal, Text, View } from "nsh";

import type { FormState } from "@/components/chat/uiBlocks/blockForm";
import { blockProps, choiceOption } from "@/components/chat/uiBlocks/catalog";
import type { BlockValue } from "@/components/chat/uiBlocks/catalog";
import { dominantTextDirection } from "@/lib/i18n/textDirection";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ShortTextarea } from "./note-field";
import { Radio } from "./radio";

type ChoiceValue = ReturnType<typeof blockProps.Choice.parse>;

export type ChoiceProps = {
  props: BlockValue;
  form?: FormState;
  testID?: string;
};

const DEFAULT_FORM: FormState = {
  values: {},
  setValue: () => {},
  press: () => {},
  disabled: true,
  chosen: new Map(),
  folds: false,
  titles: new Set(),
  notes: new Map(),
  setNote: () => {},
  answerWithNote: () => {},
  reopen: () => {},
  fieldNotes: new Map(),
  setFieldNote: () => {},
};

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export function Choice(props: ChoiceProps) {
  let last: ChoiceValue | null = null;
  const value = computed((): ChoiceValue | null => {
    const parsed = blockProps.Choice.safeParse(props.props);
    if (parsed.success) last = parsed.data;
    return last;
  });
  const form = () => props.form ?? DEFAULT_FORM;
  const noteOpen = signal(false);
  const noteOpened = signal(false);
  const note = () => {
    const current = value();
    return current ? form().fieldNotes.get(current.name) ?? "" : "";
  };

  const showNote = memo(() => noteOpen() || note().trim() !== "");
  const disabled = memo(() => form().disabled);
  const showToggle = () => !disabled() && !showNote();

  return () => {
    const current = value();
    if (!current) return null;
    const question = current.label || current.name;
    const picks = () => {
      const stored = form().values[current.name];
      return Array.isArray(stored) ? stored : stored ? [stored] : [];
    };
    const toggle = (option: string) => {
      if (disabled()) return;
      const chosen = picks();
      if (!current.multiple) {
        form().setValue(current.name, chosen.includes(option) ? "" : option);
        return;
      }
      form().setValue(current.name, chosen.includes(option) ? chosen.filter((item) => item !== option) : [...chosen, option]);
    };
    const options = current.options.map((entry) => choiceOption.parse(entry));
    const dir = dominantTextDirection(current.label, ...options.flatMap((option) => [option.label, option.description]));

    return (
      <View testID={props.testID} class="flex flex-col gap-0.5" style={dir ? { direction: dir } : undefined}>
        <If when={Boolean(current.label) || showToggle()}>
          <View class="flex items-center gap-1">
            {current.label ? (
              <Text testID={part(props.testID, "label")} class="min-w-0 shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">
                {current.label}
              </Text>
            ) : null}
            <If when={showToggle()}>
              <Button
                testID={part(props.testID, "note-toggle")}
                variant="ghost"
                size="xs"
                class="-my-1 w-[1.375rem] text-muted-foreground hover:bg-transparent hover:text-foreground"
                accessibilityLabel={t("chat.uiBlock.note.addTo", { question })}
                onPress={() => {
                  noteOpen.set(true);
                  noteOpened.set(true);
                }}
              >
                <Icon name="sticky-note" class="size-3.5" />
              </Button>
            </If>
          </View>
        </If>
        <View
          testID={part(props.testID, "options")}
          class="flex flex-col gap-0.5"
          role="group"
          accessibilityLabel={question}
        >
          {options.map(({ label: option, description }, index) => {
            const selected = memo(() => picks().includes(option));
            return (
              <View
                testID={part(props.testID, `option-${index}`)}
                onPress={() => toggle(option)}
                class={cx("rounded-lg px-2.5 py-2 pointer-coarse:min-h-11", selected() && "bg-interactive-selection", disabled() ? "cursor-not-allowed opacity-60" : "cursor-pointer")}
              >
                <View class="flex items-center gap-2">
                  {current.multiple ? (
                    <Checkbox
                      testID={part(props.testID, `option-${index}-control`)}
                      checked={selected()}
                      onChange={() => toggle(option)}
                      disabled={disabled()}
                      ariaLabel={option}
                    />
                  ) : (
                    <Radio
                      testID={part(props.testID, `option-${index}-control`)}
                      checked={selected()}
                      onChange={() => toggle(option)}
                      disabled={disabled()}
                      deselectable
                      accessibilityLabel={option}
                    />
                  )}
                  <Text class={`min-w-0 shrink text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${selected() ? "font-medium text-interactive-selection-foreground" : "text-foreground/80"}`}>
                    {option}
                  </Text>
                </View>
                {description ? (
                  <Text testID={part(props.testID, `option-${index}-description`)} class="ps-[22px] break-words text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                    {description}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
        <If when={showNote()}>
          <ShortTextarea
            testID={part(props.testID, "note")}
            className="mt-1 min-h-10"
            rows={1}
            value={note()}
            placeholder={t("chat.uiBlock.note.placeholder")}
            aria-label={t("chat.uiBlock.note.on", { question })}
            disabled={disabled()}
            autoFocus={noteOpened()}
            onChange={(event) => form().setFieldNote(current.name, event.target.value)}
            onBlur={() => {
              if (!note().trim()) noteOpen.set(false);
            }}
          />
        </If>
      </View>
    );
  };
}
