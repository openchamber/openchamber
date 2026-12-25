import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";

export type MobileSidebarFocusChipProps = {
  focus?: { filter: "attention" } | null;
  clearSidebarFocus?: () => void;
  testID?: string;
};

export function MobileSidebarFocusChip(props: MobileSidebarFocusChipProps = {}) {
  const showAll = () => t("mobile.sessions.showAllAria");

  return () => props.focus ? (
    <View class="flex-row shrink-0 px-3 py-1">
      <View class="shrink-0" tooltip={<Text>{showAll()}</Text>}>
        <Button
          testID={props.testID}
          variant="chip"
          size="sm"
          class={`px-2 antialiased ${FOCUS_FILL}`}
          accessibilityLabel={showAll()}
          onPress={() => props.clearSidebarFocus?.()}
        >
          <Text>{t("sessions.sidebar.sections.template.waiting")}</Text>
          <Icon name="close" accessibilityElementsHidden />
        </Button>
      </View>
    </View>
  ) : null;
}
