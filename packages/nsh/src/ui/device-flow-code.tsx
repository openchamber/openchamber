import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { SettingsGroupTitle } from "./settings-section";

export type DeviceFlowCodeProps = {
  title?: string;
  code: string;
  description: string;
  openLabel: string;
  onOpen: () => void;
  onCancel: () => void;
  disabled?: boolean;
  testID?: string;
};

export function DeviceFlowCode(props: DeviceFlowCodeProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const waiting = () => t("settings.github.page.flow.waiting");
  const autoRefresh = () => t("settings.github.page.flow.autoRefresh");

  return (
    <View testID={props.testID} class="gap-3 rounded-[7px] bg-tile-inset p-3 antialiased">
      <View class="gap-1">
        <SettingsGroupTitle>{props.title ?? t("settings.github.page.flow.title")}</SettingsGroupTitle>
        <Text testID={id("description")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {props.description}
        </Text>
      </View>
      <View class="flex-row flex-wrap items-center justify-between gap-3">
        <Text
          testID={id("code")}
          class="select-text rounded-[7px] border border-interactive-border bg-surface-elevated px-3 py-1.5 font-mono text-[20px] leading-[28px] tracking-widest text-surface-elevated-foreground"
        >
          {props.code}
        </Text>
        <Button testID={id("open")} size="sm" class={FOCUS_FILL} label={props.openLabel} onPress={() => props.onOpen()} />
      </View>
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <Text
          testID={id("status")}
          accessibilityLabel={`${waiting()} ${autoRefresh()}`}
          class="max-w-full text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
        >
          {waiting()}<BusyDots />{` ${autoRefresh()}`}
        </Text>
        <Button
          testID={id("cancel")}
          size="sm"
          variant="ghost"
          class={FOCUS_FILL}
          disabled={props.disabled}
          label={t("settings.common.actions.cancel")}
          onPress={() => props.onCancel()}
        />
      </View>
    </View>
  );
}
