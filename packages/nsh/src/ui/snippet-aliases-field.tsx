import { cleanup, signal, Text, View } from "nsh";
import type { Bounds, InputRef, Point, ViewRef } from "nsh";
import { Input } from "nsh/base";

import { isValidSnippetName, normalizeSnippetNameInput } from "@/lib/snippetNames";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { HairlineLight } from "./edge";
import { Icon } from "./icon";

type SnippetAliasesFieldProps = {
  aliases: string[];
  onChange: (aliases: string[]) => void;
  className?: string;
  testID?: string;
};

function contains(bounds: Bounds | undefined, { x, y }: Point) {
  if (!bounds) return false;
  const { origin, size } = bounds;
  return x >= origin.x && x < origin.x + size.width && y >= origin.y && y < origin.y + size.height;
}

export function SnippetAliasesField(props: SnippetAliasesFieldProps) {
  const draft = signal("");
  let input: InputRef | null = null;
  let inputBounds: Bounds | undefined;
  const chipBounds = new Map<string, Bounds>();
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  function add(candidates: string[], rest = "") {
    draft.set(rest);
    const aliases = props.aliases;
    const next = [...aliases];
    for (const candidate of candidates) {
      if (isValidSnippetName(candidate) && !next.some((alias) => alias.toLowerCase() === candidate.toLowerCase())) next.push(candidate);
    }
    if (next.length !== aliases.length) props.onChange(next);
  }

  function commitDraft() {
    if (draft()) add([draft()]);
  }

  return (
    <View
      testID={props.testID}
      class={cx(
        "group relative min-h-8 w-full flex-row flex-wrap items-center gap-1 rounded-[7px] bg-field-bg px-1.5 py-1 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]",
        "inset-ring-[0.5px] inset-ring-surface-elevated-foreground/16 dark:inset-ring-surface-elevated-foreground/14",
        "group-focus-within:inset-ring-[1px] group-focus-within:inset-ring-surface-elevated-foreground/26",
        props.className,
      )}
      focusable={false}
      onPressDown={({ position }) => {
        if (contains(inputBounds, position) || props.aliases.some((alias) => contains(chipBounds.get(alias), position))) return;
        input?.focus();
      }}
    >
      <HairlineLight radius={7} />
      <Each of={props.aliases}>
        {(alias) => {
          let remove: ViewRef | null = null;
          const key = alias();
          cleanup(() => { chipBounds.delete(key); });
          return (
            <View
              testID={id(`chip-${alias()}`)}
              class="h-6 max-w-full flex-row items-center gap-0.5 rounded-[4px] bg-surface-elevated-foreground/6 dark:bg-surface-elevated-foreground/[0.045] ps-1.5 pe-0.5"
              onLayout={({ bounds }) => { chipBounds.set(alias(), bounds); }}
            >
              <Text class="min-w-0 shrink truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground">{`#${alias()}`}</Text>
              <View
                ref={(node) => { remove = node; }}
                testID={id(`remove-${alias()}`)}
                accessible
                role="button"
                accessibilityLabel={t("settings.snippets.page.field.aliasRemove", { alias: alias() })}
                class="group size-5 shrink-0 items-center justify-center rounded-[4px] transition-colors"
                onPressDown={() => remove?.focus()}
                onPress={() => props.onChange(props.aliases.filter((existing) => existing !== alias()))}
              >
                <Icon name="close" class="size-3 text-muted-foreground group-hover:text-surface-elevated-foreground" />
              </View>
            </View>
          );
        }}
      </Each>
      <Input
        ref={(node) => { input = node; }}
        testID={id("input")}
        accessibilityLabel={t("settings.snippets.page.field.aliases")}
        class="h-6 min-w-[64px] flex-1 bg-transparent px-1 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground placeholder:text-muted-foreground"
        value={draft()}
        placeholder={props.aliases.length === 0 ? t("settings.snippets.page.field.aliasPlaceholder") : undefined}
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="none"
        submitBehavior="submit"
        onLayout={({ bounds }) => { inputBounds = bounds; }}
        onChange={({ value }) => {
          draft.set(value);
          const parts = value.split(/[,\s]+/).map(normalizeSnippetNameInput);
          const rest = parts.pop() ?? "";
          if (parts.length > 0) add(parts, rest);
          else draft.set(rest);
        }}
        onKeyPress={({ key }) => {
          if (key === "Backspace" && !draft() && props.aliases.length > 0) props.onChange(props.aliases.slice(0, -1));
        }}
        onSubmit={commitDraft}
        onBlur={commitDraft}
      />
    </View>
  );
}
