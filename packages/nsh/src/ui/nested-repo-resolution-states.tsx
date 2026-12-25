import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { NestedRepoDiscovery } from "@/stores/useGitStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { icons } from "./icons";
import { InitializeGitButton } from "./initialize-git-button";

export type NestedRepoResolutionStatesProps = {
  root: string | null;
  rootIsGitRepo: boolean | null;
  resolvedIsGitRepo: boolean | null;
  nestedRepos: NestedRepoDiscovery | undefined;
  onRetryDiscovery: () => void;
  emptyStateFooter?: JSX.Element;
  testID?: string;
};

export function NestedRepoResolutionStates(props: NestedRepoResolutionStatesProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => {
    if (props.rootIsGitRepo !== false || props.resolvedIsGitRepo === true) return null;

    const { nestedRepos, root } = props;
    const failed = nestedRepos === null;
    const empty = nestedRepos === "unsupported" || nestedRepos?.length === 0;
    const titleKey = empty
      ? "gitView.empty.notGitRepository"
      : failed
        ? "gitView.empty.discoverFailed"
        : nestedRepos === undefined
          ? "gitView.empty.discoveringRepositories"
          : "gitView.loading.checkingRepository";

    return (
      <View testID={props.testID} class="h-full flex-col items-center justify-center px-4">
        <Image
          testID={empty ? id("icon") : undefined}
          src={icons[empty ? "git-branch" : "loader-4"]}
          accessibilityElementsHidden
          class={`mb-3 size-6 shrink object-contain tint-current text-muted-foreground ${empty ? "" : "animate-spin"}`}
        />
        <Text testID={id("title")} class="max-w-full text-center text-[13.5px] leading-[20px] font-semibold text-foreground">
          {t(titleKey)}
        </Text>
        {failed ? (
          <Button
            testID={id("retry")}
            variant="outline"
            size="sm"
            class="mt-3 gap-1.5 px-2 focus-visible:bg-btn-outline-bg-hover"
            accessibilityLabel={t("gitView.empty.retryDiscovery")}
            onPress={props.onRetryDiscovery}
          >
            <Icon name="refresh" testID={id("retry-icon")} accessibilityElementsHidden />
            <Text>{t("gitView.empty.retryDiscovery")}</Text>
          </Button>
        ) : null}
        {empty ? (
          <>
            <Text testID={id("description")} class="mt-1 max-w-full text-center text-[12.5px] leading-[18px] text-muted-foreground">
              {t("gitView.empty.notGitRepositoryDescription")}
            </Text>
            {root ? <InitializeGitButton directory={root} testID={id("initialize")} /> : null}
            {props.emptyStateFooter}
          </>
        ) : null}
      </View>
    );
  };
}
