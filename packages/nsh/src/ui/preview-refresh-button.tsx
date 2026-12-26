import { computed, signal, Text, View } from "nsh";
import { Button } from "nsh/base";

import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Tooltip, useKeyboardHint } from "./tooltip";

export type PreviewRefreshButtonProps = {
  onRefresh: () => Promise<void>;
  className?: string;
  testID?: string;
};

export function PreviewRefreshButton(props: PreviewRefreshButtonProps) {
  const refreshing = signal(false);
  const hint = useKeyboardHint();
  const label = () => t("references.picker.preview.refresh");

  const finish = () => refreshing.set(false);
  const refresh = () => {
    if (refreshing()) return;
    hint.dismiss();
    refreshing.set(true);
    void props.onRefresh().then(finish, finish);
  };

  return (
    <View
      class={cx("flex-row shrink-0", props.className)}
      {...hint.events}
    >
      <Tooltip
        triggerTestID={props.testID ? `${props.testID}-trigger` : undefined}
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        open={hint.open()}
        side="bottom"
        sideOffset={6}
        content={<Text>{label()}</Text>}
      >
        <Button
          testID={props.testID}
          accessibilityLabel={label()}
          disabled={refreshing()}
          onPress={refresh}
          class={cx(
            "size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-[7px] focus-visible:bg-interactive-hover",
            REFERENCE_META_TEXT,
            !refreshing() && "hover:text-foreground",
          )}
        >
          <View accessibilityElementsHidden class="size-3.5">
            <Icon name="refresh" class={cx("size-3.5", refreshing() && "animate-spin")} />
          </View>
        </Button>
      </Tooltip>
    </View>
  );
}

export function OptionalRefreshButton(props: Omit<PreviewRefreshButtonProps, "onRefresh"> & { onRefresh?: () => Promise<void> }) {
  const available = computed(() => props.onRefresh !== undefined);
  const refresh = async () => { await props.onRefresh?.(); };
  return () => available() ? <PreviewRefreshButton testID={props.testID} onRefresh={refresh} className={props.className} /> : null;
}
