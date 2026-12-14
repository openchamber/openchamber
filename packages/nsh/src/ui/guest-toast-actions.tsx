import { Clipboard, resource, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";

export type GuestToastActionsProps = {
  copyText: string | undefined;
  dismiss: boolean;
  onDismiss: () => void;
  onCopy?: (text: string) => Promise<boolean>;
  testID?: string;
};

async function copyToClipboard(text: string): Promise<boolean> {
  return (await Clipboard.writeText(text)) !== "failed";
}

export function GuestToastActions(props: GuestToastActionsProps) {
  const request = signal<{ text: string; write: NonNullable<GuestToastActionsProps["onCopy"]> } | null>(null);
  const result = resource(request, async ({ text, write }) => {
    try {
      return (await write(text)) ? "copied" : "failed";
    } catch {
      return "failed";
    }
  });

  const copy = () => {
    const text = props.copyText;
    if (text === undefined || result.loading()) return;
    request.set({ text, write: props.onCopy ?? copyToClipboard });
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const copyLabel = () => t(!result.loading() && result() === "copied" ? "contextPanel.plugin.toast.copied" : "contextPanel.plugin.toast.copy");

  return (
    <View testID={props.testID} class="ms-auto shrink-0 flex-col items-end gap-1">
      <View class="flex-row items-center gap-2">
        {props.copyText !== undefined && (
          <Button
            testID={id("copy")}
            variant="secondary"
            size="xs"
            class="focus-visible:bg-btn-secondary-bg-hover"
            disabled={result.loading()}
            onPress={copy}
            accessibilityLabel={copyLabel()}
          >
            <Text accessibilityLiveRegion="polite">{copyLabel()}</Text>
          </Button>
        )}
        {props.dismiss && (
          <Button
            testID={id("dismiss")}
            size="xs"
            class="focus-visible:bg-btn-default-bg-focus"
            label={t("contextPanel.plugin.toast.ok")}
            onPress={props.onDismiss}
          />
        )}
      </View>
      {!result.loading() && result() === "failed" && (
        <Text
          testID={id("failure")}
          accessibilityLiveRegion="polite"
          class="text-[12px] leading-[17px] text-status-error-text"
        >
          {t("contextPanel.plugin.toast.copyFailed")}
        </Text>
      )}
    </View>
  );
}
