import { computed, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { ScrollableOverlay } from "./scrollable-overlay";

export type NodePlanViewProps = {
  plan: { sessionId: string; directory: string; title: string; raw: string | null };
  testID?: string;
};

export function NodePlanView(props: NodePlanViewProps) {
  const raw = computed(() => props.plan.raw ?? t("planView.error.loadFailed"));
  return (
    <ScrollableOverlay testID={props.testID} class="h-full" outerClass="h-full">
      <View testID={props.testID ? `${props.testID}-content` : undefined} selectable class="shrink-0 p-4">
        {raw() === "" ? null : (
          <Text class="text-start whitespace-pre-wrap break-words font-mono text-[14px] leading-[21px] select-text antialiased">
            {raw()}
          </Text>
        )}
      </View>
    </ScrollableOverlay>
  );
}
