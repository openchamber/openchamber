import { Text, View } from "nsh";
import type { InputRef } from "nsh";

import {
  SELECTION_QUICK_REPLIES_MAX,
  SELECTION_QUICK_REPLY_ICONS,
  SELECTION_QUICK_REPLY_PROMPT_MAX,
  selectionQuickReplyIconSchema,
  type SelectionQuickReply,
  type SelectionQuickReplyIcon,
} from "@/lib/selectionQuickReplies";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { rowTooltip } from "./row-tooltip";
import { Select } from "./select";
import { SETTINGS_ICON_BUTTON_CLASS, SettingsStackedField } from "./settings-section";

const ICON_LABEL_KEYS = {
  "thumb-up": "settings.openchamber.visual.field.selectionQuickReplyIcon.thumbUp",
  "question-mark": "settings.openchamber.visual.field.selectionQuickReplyIcon.question",
  check: "settings.openchamber.visual.field.selectionQuickReplyIcon.check",
  lightbulb: "settings.openchamber.visual.field.selectionQuickReplyIcon.lightbulb",
  "book-open": "settings.openchamber.visual.field.selectionQuickReplyIcon.book",
  bug: "settings.openchamber.visual.field.selectionQuickReplyIcon.bug",
  fire: "settings.openchamber.visual.field.selectionQuickReplyIcon.fire",
  search: "settings.openchamber.visual.field.selectionQuickReplyIcon.search",
  sparkling: "settings.openchamber.visual.field.selectionQuickReplyIcon.sparkles",
} as const satisfies Record<SelectionQuickReplyIcon, I18nKey>;

function IconLabel(props: { icon: SelectionQuickReplyIcon }) {
  return (
    <View class="min-w-0 flex-row items-center gap-2">
      <Icon name={props.icon} class="size-3.5 shrink-0" />
      <Text class="min-w-0 shrink truncate">{t(ICON_LABEL_KEYS[props.icon])}</Text>
    </View>
  );
}

const iconLabel = (value: string | undefined) => {
  const icon = selectionQuickReplyIconSchema.safeParse(value);
  return icon.success ? <IconLabel icon={icon.data} /> : null;
};

export function SelectionQuickRepliesField(props: { testID?: string }) {
  const replies = select(useUIStore, (state) => state.selectionQuickReplies);
  const setReplies = (next: SelectionQuickReply[]) => useUIStore.getState().setSelectionQuickReplies(next);
  const inputs: InputRef[] = [];
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const replace = (index: number, next: Partial<SelectionQuickReply>) =>
    setReplies(replies().map((reply, current) => (current === index ? { ...reply, ...next } : reply)));

  const addReply = () => {
    const blank = replies().findIndex((reply) => !reply.prompt.trim());
    if (blank >= 0) inputs[blank]?.focus();
    else if (replies().length < SELECTION_QUICK_REPLIES_MAX) setReplies([...replies(), { icon: "question-mark", prompt: "" }]);
  };

  const rows = () => Array.from({ length: replies().length }, (_, index) => index);

  return (
    <SettingsStackedField
      testID={props.testID}
      label={t("settings.openchamber.visual.field.selectionQuickReplies")}
      info={t("settings.openchamber.visual.field.selectionQuickRepliesInfo")}
      settingsItem="chat.selection-quick-replies"
      controlClass="w-full max-w-[34rem] flex-col items-stretch"
    >
      {rows().map((index) => (
        <View testID={id(`row-${index}`)} class="flex-row flex-wrap items-center gap-2">
          <Select
            testID={id(`icon-${index}`)}
            label={t("settings.openchamber.visual.field.selectionQuickReplyIconAria", { index: index + 1 })}
            value={replies()[index]?.icon}
            options={SELECTION_QUICK_REPLY_ICONS.map((icon) => ({ value: icon, title: t(ICON_LABEL_KEYS[icon]) }))}
            renderValue={(option) => iconLabel(option?.value)}
            renderOption={(option) => iconLabel(option.value)}
            triggerClass="h-8 w-[10.5rem]"
            onValueChange={(value) => {
              const icon = selectionQuickReplyIconSchema.safeParse(value);
              if (icon.success) replace(index, { icon: icon.data });
            }}
          />
          <Input
            testID={id(`prompt-${index}`)}
            inputRef={(node) => { inputs[index] = node; }}
            value={replies()[index]?.prompt ?? ""}
            placeholder={t("settings.openchamber.visual.field.selectionQuickReplyPromptPlaceholder")}
            label={t("settings.openchamber.visual.field.selectionQuickReplyPromptAria", { index: index + 1 })}
            onChange={(value) => replace(index, { prompt: value.slice(0, SELECTION_QUICK_REPLY_PROMPT_MAX) })}
            class="min-w-[12rem] flex-1"
          />
          <View tooltip={rowTooltip(t("settings.openchamber.visual.field.selectionQuickReplyRemove"))}>
            <Button
              testID={id(`remove-${index}`)}
              variant="ghost"
              size="xs"
              class={`${SETTINGS_ICON_BUTTON_CLASS} focus-visible:bg-interactive-hover`}
              accessibilityLabel={t("settings.openchamber.visual.field.selectionQuickReplyRemoveAria", { index: index + 1 })}
              onPress={() => setReplies(replies().filter((_, current) => current !== index))}
            >
              <Icon name="delete-bin" class="size-4" />
            </Button>
          </View>
        </View>
      ))}
      <Button
        testID={id("add")}
        variant="outline"
        size="xs"
        class="self-start"
        disabled={replies().length >= SELECTION_QUICK_REPLIES_MAX}
        onPress={addReply}
      >
        <Icon name="add" class="size-4" />
        <Text>{t("settings.openchamber.visual.field.selectionQuickReplyAdd")}</Text>
      </Button>
    </SettingsStackedField>
  );
}
