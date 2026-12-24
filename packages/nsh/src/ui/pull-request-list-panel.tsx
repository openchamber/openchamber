import { Text, View } from "nsh";
import type { ViewRef } from "nsh";

import type { pullRequestFilterChoices } from "@/components/views/git/pullRequestFilter";
import { isSelectedPullRequest, type ChangeRequestEntry, type PullRequestComparison } from "@/components/views/git/pullRequestSelection";
import type { I18nKey } from "@/lib/i18n";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";

import { translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { PullRequestFilterButton } from "./pull-request-filter-button";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";

const LABEL = "text-[13.5px] leading-[20px]";
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";

export type PullRequestListPanelProps = {
  comparison: PullRequestComparison;
  onSelect: (pr: ChangeRequestEntry) => void;
  focusSelected?: boolean;
  onFocused?: () => void;
  descriptor?: SourceControlProviderDescriptor;
  filterChoices?: ReturnType<typeof pullRequestFilterChoices>;
  testID?: string;
};

export function PullRequestListPanel(props: PullRequestListPanelProps) {
  const descriptor = () => props.descriptor ?? unknownProviderDescriptor(props.comparison.provider ?? "");
  const tc = (key: I18nKey) => translate(changeRequestCopy(key, descriptor().terminology.changeRequest));
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const refreshLabel = () => translate("session.githubIssuePicker.actions.refresh");
  const showsProject = () => new Set(props.comparison.prs.map((pr) => joinProjectPath(pr.project.owner, pr.project.name))).size > 1;

  const retryButton = (key: string) => (
    <Button testID={part(key)} variant="outline" size="sm" onPress={() => void props.comparison.refresh()} label={tc("diffView.actions.retry")} />
  );

  const row = (pr: ChangeRequestEntry) => {
    const selected = isSelectedPullRequest(props.comparison, pr);
    const key = `${joinProjectPath(pr.project.owner, pr.project.name)}#${pr.number}`;
    return (
      <View
        testID={part(`pr-${key}`)}
        ref={(ref: ViewRef) => {
          if (selected && props.focusSelected) {
            ref.focus();
            props.onFocused?.();
          }
        }}
        role="button"
        accessibilityState={{ selected }}
        class={cx(
          "w-full min-w-0 flex-col gap-0.5 rounded-md px-2.5 py-2 transition-colors",
          selected ? "bg-interactive-selection/45 text-foreground" : "text-foreground/85 hover:bg-interactive-hover/60 hover:text-foreground",
        )}
        onPress={() => props.onSelect(pr)}
      >
        <Text
          class={cx("truncate whitespace-nowrap text-start", LABEL, selected ? "font-semibold text-foreground" : "font-medium")}
          style={{ writingDirection: "auto" }}
          tooltip={rowTooltip(pr.title)}
        >
          <Text class="tabular-nums text-muted-foreground">{formatChangeRequestReference(descriptor(), pr.number)}</Text>
          {` ${pr.title}`}
        </Text>
        <Text class={cx("truncate whitespace-nowrap text-start text-muted-foreground", MICRO)} style={{ writingDirection: "ltr" }}>
          {`${pr.head} → ${pr.base}${showsProject() ? ` · ${joinProjectPath(pr.project.owner, pr.project.name)}` : ""}`}
        </Text>
      </View>
    );
  };

  const body = () => {
    const comparison = props.comparison;
    if (comparison.loading && comparison.prs.length === 0) {
      return (
        <View testID={part("loading")} class="flex-1 flex-row items-center justify-center gap-2 px-4 text-muted-foreground">
          <Icon name="loader-4" class="size-4 animate-spin" />
          <Text class={LABEL}>{tc("session.githubPrPicker.loading.pullRequests")}</Text>
        </View>
      );
    }
    if (comparison.error && comparison.prs.length === 0 && !comparison.hasMore) {
      return (
        <View testID={part("error")} class="flex-1 flex-col items-center justify-center gap-2 px-4">
          <Text class={cx("text-center text-muted-foreground", META)}>{comparison.error}</Text>
          {retryButton("retry")}
        </View>
      );
    }
    if (comparison.prs.length === 0 && !comparison.hasMore) {
      const partial = !comparison.error && comparison.incompleteProjectIds.length > 0;
      return (
        <View testID={part("empty")} class="flex-1 flex-col items-center justify-center gap-2 px-4 text-muted-foreground">
          <Text class={cx("text-center", META)}>{tc(partial ? "pullRequestComparison.partial" : "session.githubPrPicker.empty.noPullRequestsFound")}</Text>
          {partial ? retryButton("retry") : null}
        </View>
      );
    }
    return (
      <ScrollableOverlay testID={part("list")} outerClass="min-h-0 flex-1" contentClass="px-1.5 pb-3" disableHorizontal>
        {comparison.visiblePrs.length === 0 ? (
          <Text class={cx("px-4 py-6 text-center text-muted-foreground", META)}>{tc("session.githubPrPicker.empty.noPullRequestsFound")}</Text>
        ) : null}
        <View class="flex-col gap-0.5">{comparison.visiblePrs.map(row)}</View>
        {comparison.error ? <Text class={cx("px-2.5 pt-2 text-muted-foreground", META)}>{comparison.error}</Text> : null}
        {!comparison.error && comparison.incompleteProjectIds.length > 0 ? (
          <View class={cx("flex-row items-center justify-between gap-2 px-2.5 pt-2 text-muted-foreground", META)}>
            <Text>{tc("pullRequestComparison.partial")}</Text>
            {retryButton("partial-retry")}
          </View>
        ) : null}
        {comparison.hasMore ? (
          <View class="flex-row justify-center pt-2">
            <Button
              testID={part("more")}
              variant="ghost"
              size="xs"
              disabled={comparison.loadingMore}
              onPress={() => void comparison.loadMore()}
              class="px-3 text-muted-foreground hover:text-foreground"
            >
              {comparison.loadingMore ? (
                <View class="flex-row items-center gap-1">
                  <Icon name="loader-4" class="size-3 animate-spin" />
                  <Text>{translate("gitView.history.loadingMore")}</Text>
                </View>
              ) : (
                <Text>{comparison.error ? tc("diffView.actions.retry") : tc("session.githubPrPicker.actions.loadMore")}</Text>
              )}
            </Button>
          </View>
        ) : null}
      </ScrollableOverlay>
    );
  };

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <View class="shrink-0 flex-row items-center gap-1 px-2.5 pt-2 pb-1.5">
        <View class="relative min-w-0 flex-1 flex-row items-center" tooltip={rowTooltip(tc("session.githubPrPicker.searchPlaceholder"))}>
          <Input
            testID={part("search")}
            size="compact"
            value={props.comparison.query}
            onChange={(value) => props.comparison.setQuery(value)}
            placeholder={tc("pullRequestComparison.searchShort")}
            label={tc("session.githubPrPicker.searchPlaceholder")}
            class={cx("ps-8", props.comparison.query ? "pe-14" : "pe-9")}
          />
          <View class="pointer-events-none absolute start-2.5 top-0 bottom-0 justify-center">
            <Icon name="search" class="size-3.5 text-muted-foreground" />
          </View>
          {props.comparison.query ? (
            <View
              testID={part("clear")}
              role="button"
              accessibilityLabel={translate("gitView.history.actions.cancelButton")}
              class="absolute end-7 size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              onPress={() => props.comparison.setQuery("")}
            >
              <Icon name="close" class="size-3.5" />
            </View>
          ) : null}
          <View class="absolute end-1.5 size-6 items-center justify-center">
            <PullRequestFilterButton testID={part("filter")} comparison={props.comparison} positionerClassName="z-[70]" filterChoices={props.filterChoices} />
          </View>
        </View>
        <Tooltip side="bottom" sideOffset={6} content={<Text>{refreshLabel()}</Text>}>
          <Button
            testID={part("refresh")}
            variant="ghost"
            size="sm"
            class="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground"
            disabled={props.comparison.loading}
            onPress={() => void props.comparison.refresh()}
            accessibilityLabel={refreshLabel()}
          >
            <Icon name="refresh" class="size-4" />
          </Button>
        </Tooltip>
      </View>
      {body()}
    </View>
  );
}
