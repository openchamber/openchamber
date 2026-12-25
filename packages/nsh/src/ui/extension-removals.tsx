import { Text, View, signal } from "nsh";

import type { uninstallGuest } from "@/lib/guests/install";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from "./settings-section";
import { toast } from "./toast";

type Removal = { id: string; name: string };

export type ExtensionRemovalsProps = {
  enabled: boolean;
  removals?: readonly Removal[];
  reload?: () => void;
  keepSyncedExtension?: (id: string) => Promise<boolean>;
  uninstallGuest?: typeof uninstallGuest;
  busy?: boolean;
  testID?: string;
};

const EMPTY: readonly Removal[] = [];

export function ExtensionRemovals(props: ExtensionRemovalsProps) {
  const pending = signal(false);
  const disabled = () => pending() || props.busy === true;
  const removals = () => props.removals ?? EMPTY;

  const act = async (task: () => Promise<boolean>) => {
    if (disabled()) return;
    pending.set(true);
    try {
      if (!await task()) toast.error(t("settings.account.storage.removals.failed"));
    } finally {
      pending.set(false);
      props.reload?.();
    }
  };

  return (
    <If when={props.enabled && removals().length > 0}>
      <View testID={props.testID} class="gap-1.5">
        <SettingsGroupTitle>{t("settings.account.storage.removals.title")}</SettingsGroupTitle>
        <Text
          testID={props.testID ? `${props.testID}-description` : undefined}
          class={`${SETTINGS_HELPER_CLASS} text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]`}
        >
          {t("settings.account.storage.removals.description")}
        </Text>
        <View class="gap-1" role="list">
          <Each of={removals()} key={(removal: Removal) => removal.id}>
            {(removal) => {
              const rowID = () => props.testID ? `${props.testID}-${removal().id}` : undefined;
              return (
                <View testID={rowID()} class="min-w-0 flex-row flex-wrap items-center gap-2">
                  <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                    {removal().name}
                  </Text>
                  <Button
                    testID={rowID() ? `${rowID()}-keep` : undefined}
                    size="xs"
                    variant="outline"
                    disabled={disabled()}
                    class={FOCUS_FILL}
                    onPress={() => void act(async () => (await props.keepSyncedExtension?.(removal().id)) ?? false)}
                    label={t("settings.account.storage.removals.keep")}
                  />
                  <Button
                    testID={rowID() ? `${rowID()}-remove` : undefined}
                    size="xs"
                    variant="destructive"
                    disabled={disabled()}
                    class={FOCUS_FILL}
                    onPress={() => void act(async () => (await props.uninstallGuest?.(removal().id))?.ok ?? false)}
                    label={t("settings.account.storage.removals.remove")}
                  />
                </View>
              );
            }}
          </Each>
        </View>
      </View>
    </If>
  );
}
