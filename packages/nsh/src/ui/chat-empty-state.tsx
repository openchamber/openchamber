import { Text, View } from "nsh";

import type { GlobalState } from "@/sync/types";
import { t } from "../lib/i18n";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";

export type ChatEmptyStateProps = {
  initError?: GlobalState["error"];
  mutedForeground?: string;
  testID?: string;
};

export default function ChatEmptyState(props: ChatEmptyStateProps) {
  const mutedColor = () => ({ color: props.mutedForeground || undefined });

  return (
    <View testID={props.testID} class="min-h-full w-full items-center justify-center gap-6 antialiased">
      <View testID={props.testID && `${props.testID}-logo`} class="shrink-0 opacity-20">
        <OpenChamberLogo width={140} height={140} label={t("openChamberLogo.aria.logo")} />
      </View>
      {props.initError ? (
        <View class="w-full max-w-[448px] items-center gap-2 px-4">
          <Text
            testID={props.testID && `${props.testID}-error-title`}
            class="max-w-full text-center text-[16px] leading-[24px] font-medium text-destructive"
          >
            {t("chat.emptyState.opencodeUnreachable")}
          </Text>
          {props.initError.message ? (
            <Text testID={props.testID && `${props.testID}-detail`} class="max-w-full text-center text-[16px] leading-[24px] text-surface-muted-foreground" style={mutedColor()}>
              {props.initError.message}
            </Text>
          ) : <View class="h-0" />}
        </View>
      ) : (
        <Text testID={props.testID && `${props.testID}-prompt`} class="max-w-full text-start text-[16px] leading-[24px] text-surface-muted-foreground" style={mutedColor()}>
          {t("chat.emptyState.startNewChat")}
        </Text>
      )}
    </View>
  );
}
