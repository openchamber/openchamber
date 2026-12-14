import { Text, View } from "nsh";
import type { IconName } from "@/components/icon/icons";

import { phoneSurface } from "../host/phone-surface";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName as NativeIconName } from "./icons";
import { Spinner } from "./spinner";

export type ComposerStatusStripProps = {
  icon?: IconName;
  spin?: boolean;
  text: string;
  testID?: string;
};

const MARK_CLASS = "size-3.5 shrink-0 text-muted-foreground";

function hasNativeIcon(name: IconName): name is IconName & NativeIconName {
  return Object.hasOwn(icons, name);
}

export function ComposerStatusStrip(props: ComposerStatusStripProps) {
  const leadingMark = () => {
    if (props.spin) {
      return <Spinner testID={props.testID && `${props.testID}-spinner`} class={MARK_CLASS} />;
    }

    const icon = props.icon;
    return icon && hasNativeIcon(icon) ? (
      <View testID={props.testID && `${props.testID}-icon`} accessibilityElementsHidden class="size-3.5 shrink-0">
        <Icon name={icon} class={MARK_CLASS} />
      </View>
    ) : null;
  };

  return (
    <View
      testID={props.testID}
      role="group"
      accessibilityLabel={props.text}
      accessibilityLiveRegion="polite"
      class="min-w-0 shrink-0 border-b border-oc-edge antialiased"
    >
      <View class={`flex-row items-center gap-2 ps-3 pe-3 ${phoneSurface() ? "h-10" : "h-8"}`}>
        {leadingMark()}
        <Text class={`min-w-0 flex-1 truncate text-start text-muted-foreground ${phoneSurface() ? "text-[16px] leading-[23px]" : "text-[12.5px] leading-[18px]"}`}>
          {props.text}
        </Text>
      </View>
    </View>
  );
}
