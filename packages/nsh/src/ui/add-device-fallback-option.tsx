import { computed, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Checkbox } from "./checkbox";

export type AddDeviceFallbackOptionProps = {
  transport: "local" | "lan" | "relay";
  hasLanUrl: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground text-start";

export function AddDeviceFallbackOption(props: AddDeviceFallbackOptionProps) {
  const available = computed(() => props.transport === "lan" || (props.transport === "relay" && props.hasLanUrl));
  const label = () => props.transport === "lan"
    ? t("settings.remoteInstances.clientAuth.addDevice.fallback.relay")
    : t("settings.remoteInstances.clientAuth.addDevice.fallback.preferLocal");

  return () => {
    if (!available()) return null;
    return (
      <>
        <View
          testID={props.testID}
          class="max-w-full self-start cursor-pointer flex-row items-center gap-2 pt-1"
          focusable={false}
          accessible={false}
          onPress={() => props.onChange(!props.checked)}
        >
          <Checkbox
            testID={props.testID && `${props.testID}-checkbox`}
            checked={props.checked}
            onChange={(checked) => props.onChange(checked)}
            ariaLabel={label()}
            class="focus-visible:bg-interactive-hover focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <Text testID={props.testID && `${props.testID}-label`} class={`min-w-0 shrink ${META}`}>
            {label()}
          </Text>
        </View>
        {props.transport === "lan" ? (
          <Text
            testID={props.testID && `${props.testID}-hint`}
            class={META}
            style={{ visibility: props.checked ? "hidden" : "visible" }}
            accessibilityElementsHidden={props.checked}
          >
            {t("settings.remoteInstances.clientAuth.addDevice.noNotificationsHint")}
          </Text>
        ) : null}
      </>
    );
  };
}
