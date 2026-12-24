import { Image, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { useGitCleanLine } from "../ported/components/views/git/useGitCleanLine";
import { Button } from "./button";
import { Icon } from "./icon";
import { icons } from "./icons";

export type GitEmptyStateProps = {
  onOpenStashes?: () => void;
  description?: string | null;
  testID?: string;
};

export function GitEmptyState(props: GitEmptyStateProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const cleanLine = useGitCleanLine(t("gitView.empty.cleanDescription"));
  const stashLabel = () => t("gitView.stashes.title");

  return (
    <View testID={props.testID} class="flex-col items-center justify-center px-4 py-10">
      <Image
        testID={id("icon")}
        src={icons["git-commit"]}
        accessibilityElementsHidden
        class="mb-4 size-10 shrink-0 tint-current text-muted-foreground/70"
      />
      <Text
        testID={id("title")}
        class="mb-1 max-w-full text-center text-[13.5px] leading-[20px] font-semibold text-foreground"
      >
        {t("gitView.empty.cleanTitle")}
      </Text>
      <Text
        testID={id("description")}
        class="mb-4 max-w-full text-center text-[12.5px] leading-[18px] text-muted-foreground"
      >
        {props.description ?? cleanLine()}
      </Text>
      <If when={props.onOpenStashes}>
        <Button
          testID={id("stashes")}
          variant="outline"
          size="sm"
          class="gap-1.5 px-2 focus-visible:bg-btn-outline-bg-hover"
          accessibilityLabel={stashLabel()}
          onPress={() => props.onOpenStashes?.()}
        >
          <Icon name="archive-stack" testID={id("stash-icon")} accessibilityElementsHidden />
          <Text>{stashLabel()}</Text>
        </Button>
      </If>
    </View>
  );
}
