import { Image, Text, View } from "nsh";

import { direction, t, type LayoutDirection } from "../lib/i18n";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

type SettingsLegacyFormatNoteProps = {
  legacy: boolean;
  path?: string | null;
  direction?: LayoutDirection;
  class?: string;
  testID?: string;
};

export function SettingsLegacyFormatNote(props: SettingsLegacyFormatNoteProps) {
  return () => props.legacy ? (
    <View
      testID={props.testID}
      class={`mb-4 flex-row items-start gap-1.5 text-muted-foreground ${props.class ?? ""}`}
      tooltip={props.path ? (
        <TooltipContent>
          <Text style={{ writingDirection: "ltr" }}>{props.path}</Text>
        </TooltipContent>
      ) : undefined}
    >
      <Image
        testID={props.testID ? `${props.testID}-icon` : undefined}
        src={icons.information}
        accessibilityElementsHidden
        class="mt-[0.15625rem] size-3.5 shrink-0 tint-current opacity-70"
      />
      <Text
        testID={props.testID ? `${props.testID}-text` : undefined}
        class="min-w-0 shrink text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] antialiased"
        style={{ writingDirection: props.direction ?? direction() }}
      >
        {t("settings.common.legacyFormat.note")}
      </Text>
    </View>
  ) : null;
}
