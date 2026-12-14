import { Text, View } from "nsh";

import { t } from "../lib/i18n";

export type SessionRecapNoteProps = {
  sessionId: string;
  directory?: string;
  isMobile: boolean;
  visibleRecap?: string | null;
  testID?: string;
};

const plainRecap = (recap: string): string => recap
  .replace(/`([^`]+)`/g, "$1")
  .replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/[ \t\n\r\f]+/g, " ")
  .replace(/^ | $/g, "");

export function SessionRecapNote(props: SessionRecapNoteProps) {
  return () => {
    const recap = props.visibleRecap;
    if (!recap) return null;

    return (
      <View testID={props.testID} accessibilityLabel={t("chat.recap.aria")}>
        <Text
          class="text-[12.5px] leading-[18px] text-start text-muted-foreground antialiased"
          style={{ numberOfLines: props.isMobile ? 3 : 2 }}
        >
          <Text class="italic">{`${t("chat.recap.label")} `}</Text>
          {plainRecap(recap)}
        </Text>
      </View>
    );
  };
}
