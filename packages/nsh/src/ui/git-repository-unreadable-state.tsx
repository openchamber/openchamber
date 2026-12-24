import { Image, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { icons } from "./icons";
import { ScrollableOverlay } from "./scrollable-overlay";

export type GitRepositoryUnreadableStateProps = {
  directory: string;
  message: string;
  recheckRepository?: (directory: string) => Promise<boolean>;
  retrying?: boolean;
  testID?: string;
};

export function GitRepositoryUnreadableState(props: GitRepositoryUnreadableStateProps) {
  const pending = signal(false);
  const disabled = () => pending() || props.retrying === true;
  const retryLabel = () => t("gitView.empty.repositoryUnreadableRetry");
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  const retry = async () => {
    if (disabled() || !props.recheckRepository) return;
    pending.set(true);
    try {
      await props.recheckRepository(props.directory);
    } finally {
      pending.set(false);
    }
  };

  return (
    <View testID={props.testID} class="h-full w-full flex-col items-center justify-center px-4 text-center">
      <Image
        testID={id("icon")}
        src={icons["git-branch"]}
        accessibilityElementsHidden
        class="mb-3 size-6 tint-current text-muted-foreground"
      />
      <Text testID={id("title")} class="max-w-full text-[13.5px] leading-[20px] font-semibold text-foreground">
        {t("gitView.empty.repositoryUnreadable")}
      </Text>
      <Text testID={id("description")} class="mt-1 max-w-full text-[12.5px] leading-[18px] text-muted-foreground">
        {t("gitView.empty.repositoryUnreadableDescription")}
      </Text>
      <ScrollableOverlay
        frameTestID={id("diagnostic-frame")}
        testID={id("diagnostic")}
        outerClass="mt-3 max-h-40 w-full max-w-md shrink rounded-[9px] bg-tile-inset"
        class="max-h-40 shrink"
        contentClass="p-3"
        disableHorizontal
        fillContainer={false}
      >
        <View selectable class="w-full">
          {props.message ? (
            <Text class="w-full select-text text-start font-mono text-[12px] leading-[17px] text-foreground whitespace-pre-wrap break-words">
              {props.message}
            </Text>
          ) : null}
        </View>
      </ScrollableOverlay>
      <Button
        testID={id("retry")}
        variant="outline"
        size="sm"
        class="mt-3 gap-1.5 px-2 focus-visible:bg-btn-outline-bg-hover"
        accessibilityLabel={retryLabel()}
        onPress={() => void retry()}
        disabled={disabled()}
      >
        <Icon name="refresh" accessibilityElementsHidden />
        <Text>{retryLabel()}</Text>
      </Button>
    </View>
  );
}
