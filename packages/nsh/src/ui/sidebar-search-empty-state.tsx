import { Text, View } from "nsh";
import { t } from "../lib/i18n";
import { typography } from "./typography";

export type SidebarSearchEmptyStateProps = {
  testID?: string;
};

export function SidebarSearchEmptyState(props: SidebarSearchEmptyStateProps) {
  return () => {
    return (
      <View testID={props.testID} class="py-6 text-center text-muted-foreground">
        <Text class={`${typography("ui-label")} font-semibold`}>{t('sessions.sidebar.empty.noMatches.title')}</Text>
        <Text class={`${typography("meta")} mt-1`}>{t('sessions.sidebar.empty.noMatches.description')}</Text>
      </View>
    );
  };
}
