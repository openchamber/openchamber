import { Text, View } from "nsh";
import { t } from "../lib/i18n";

export type SidebarSearchEmptyStateProps = {
  testID?: string;
};

export function SidebarSearchEmptyState(props: SidebarSearchEmptyStateProps) {
  return () => {
    return (
      <View testID={props.testID} class="py-6 text-center text-muted-foreground">
        <Text class="text-[13.5px] leading-[20px] font-semibold">{t('sessions.sidebar.empty.noMatches.title')}</Text>
        <Text class="text-[12.5px] leading-[18px] mt-1">{t('sessions.sidebar.empty.noMatches.description')}</Text>
      </View>
    );
  };
}
