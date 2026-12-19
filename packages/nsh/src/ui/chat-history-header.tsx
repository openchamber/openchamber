import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";

export function ChatHistoryHeader(props: { shown: boolean; loading: boolean; onLoadOlder: () => void; testID?: string; buttonTestID?: string }) {
  return (
    <View testID={props.testID} class="h-12 select-none items-center pt-3 pb-1">
      {props.shown ? (
        <Button
          testID={props.buttonTestID}
          variant="secondary"
          size="sm"
          disabled={props.loading}
          onPress={props.onLoadOlder}
          accessibilityLabel={t("chat.history.loadOlder")}
        >
          {props.loading ? <Icon name="loader-4" class="size-4 animate-spin" /> : null}
          <Text>{t("chat.history.loadOlder")}</Text>
        </Button>
      ) : null}
    </View>
  );
}
