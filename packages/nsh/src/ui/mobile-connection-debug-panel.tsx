import { cleanup, Clipboard, safeAreaInsets, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";

export type MobileConnectionDebugPanelProps = {
  onClose: () => void;
  entries?: readonly string[];
  getDebugText?: () => string;
  copyTextToClipboard?: (text: string) => boolean | Promise<boolean>;
  safeAreaInsets?: { top?: number; bottom?: number };
  testID?: string;
};

async function copyToNativeClipboard(text: string): Promise<boolean> {
  return (await Clipboard.writeText(text)) !== "failed";
}

export function MobileConnectionDebugPanel(props: MobileConnectionDebugPanelProps) {
  const entries = props.entries ?? [];
  const hasEntries = entries.length > 0;
  const log = entries.join("\n");
  const insets = safeAreaInsets();
  const copied = signal(false);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let mounted = true;
  cleanup(() => {
    mounted = false;
    for (const timer of timers) clearTimeout(timer);
  });

  const handleCopy = async () => {
    if (!hasEntries) return;
    try {
      const text = props.getDebugText?.() ?? props.entries?.join("\n") ?? log;
      const ok = await (props.copyTextToClipboard ?? copyToNativeClipboard)(text);
      if (!ok || !mounted) return;
      copied.set(true);
      const timer = setTimeout(() => {
        timers.delete(timer);
        copied.set(false);
      }, 2000);
      timers.add(timer);
    } catch {
      return;
    }
  };

  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const copyLabel = () => t(copied() ? "mobile.connectionDebug.copied" : "mobile.connectionDebug.copy");

  return (
    <View
      testID={props.testID}
      class="absolute inset-0 z-[70] flex-col bg-background text-foreground antialiased"
      style={{ paddingTop: props.safeAreaInsets?.top ?? insets().top, paddingBottom: props.safeAreaInsets?.bottom ?? insets().bottom }}
    >
      <View testID={partID("header")} class="shrink-0 flex-row items-center justify-between gap-2 border-b border-oc-edge px-4 py-2.5">
        <Text testID={partID("title")} role="header" accessibilityLevel={2} class="min-w-0 shrink truncate text-start text-[13.5px] leading-[20px] text-foreground">
          {t("mobile.connectionDebug.title")}
        </Text>
        <View class="shrink-0 flex-row items-center gap-1.5">
          <Button
            testID={partID("copy")}
            variant="outline"
            size="sm"
            class="gap-1.5 px-2 focus-visible:bg-btn-outline-bg-hover"
            accessibilityLabel={copyLabel()}
            onPress={() => void handleCopy()}
            disabled={!hasEntries}
          >
            <View
              testID={partID(copied() ? "copied-icon" : "copy-icon")}
              accessibilityElementsHidden
              class="pointer-events-none size-4 shrink-0"
            >
              <Icon name={copied() ? "check" : "file-copy"} />
            </View>
            <Text>{copyLabel()}</Text>
          </Button>
          <Button
            testID={partID("close")}
            variant="ghost"
            size="icon"
            class="focus-visible:bg-btn-ghost-bg-hover"
            accessibilityLabel={t("mobile.connectionDebug.close")}
            onPress={props.onClose}
          >
            <View accessibilityElementsHidden class="pointer-events-none size-[18px]">
              <Icon name="close" class="size-[18px]" />
            </View>
          </Button>
        </View>
      </View>
      <ScrollableOverlay
        frameTestID={partID("scroll")}
        testID={partID("scroll-target")}
        outerClass="min-h-0 flex-1"
        class="px-4 py-3"
        disableHorizontal
      >
        {!hasEntries ? (
          <Text testID={partID("empty-text")} class="text-start text-[16px] leading-[24px] text-muted-foreground">
            {t("mobile.connectionDebug.empty")}
          </Text>
        ) : (
          <Text testID={partID("log")} class="whitespace-pre-wrap break-words select-text text-start font-mono text-[12px] leading-[18px] text-muted-foreground">
            {log}
          </Text>
        )}
      </ScrollableOverlay>
    </View>
  );
}
