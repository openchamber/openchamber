import { effect, Image, keymap, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { icons } from "./icons";
import { Input } from "./input/input";

export type SettingsSidebarSearchProps = {
  value: string;
  onChange: (value: string) => void;
  testID?: string;
};

export type SettingsSidebarNoMatchesProps = {
  query: string;
  testID?: string;
};

export function SettingsSidebarSearch(props: SettingsSidebarSearchProps) {
  const focused = signal(false);
  const keys = { when: "always", forFocus: true, overFocused: true } as const;

  effect(() => {
    if (focused() && props.value) return keymap.bind("escape", () => props.onChange(""), keys);
  });
  const label = () => t("settings.common.sidebar.searchPlaceholder");
  return (
    <View class="relative mt-3">
      <Input
        testID={props.testID}
        value={props.value}
        onChange={(value) => props.onChange(value)}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        placeholder={label()}
        label={label()}
        class="px-0 max-[1025px]:pointer-coarse:h-9"
        inputClass="h-8 ps-7 pe-2.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:text-[16px]"
      />
      <Image
        testID={props.testID ? `${props.testID}-icon` : undefined}
        src={icons.search}
        accessibilityElementsHidden
        class="pointer-events-none absolute start-2 top-[0.5625rem] size-3.5 tint-current text-muted-foreground max-[1025px]:pointer-coarse:top-[0.6875rem]"
      />
    </View>
  );
}

export function SettingsSidebarNoMatches(props: SettingsSidebarNoMatchesProps) {
  return (
    <Text
      testID={props.testID}
      class="w-full px-2 py-6 text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
    >
      {t("settings.common.sidebar.noMatches", { query: props.query.trim() })}
    </Text>
  );
}
