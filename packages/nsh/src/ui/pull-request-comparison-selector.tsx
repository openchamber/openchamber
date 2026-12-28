import { effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import type { I18nKey } from "@/lib/i18n";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import type { ChangeRequest } from "@/lib/source-control/types";
import type { WalkthroughSource } from "@/lib/walkthrough/types";
import type { pullRequestFilterChoices } from "@/components/views/git/pullRequestFilter";
import type { PullRequestComparison } from "@/components/views/git/pullRequestSelection";

import { Button } from "./button";
import { Command } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { dropdownTriggerVariants, DropdownTriggerEdges } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { DEFAULT_PULL_REQUEST_FILTER, PullRequestFilterButton } from "./pull-request-filter-button";
import { Spinner } from "./spinner";
import { rowTooltip } from "./row-tooltip";
import { TooltipPressable, TooltipView } from "./tooltip-hold";
import { template } from "../lib/i18n";
import { scaled } from "./root-size";

export type PullRequestSource = Extract<WalkthroughSource, { kind: "pr" }>;

export type { PullRequestComparison };

export type PullRequestComparisonSelectorProps = {
  comparison: PullRequestComparison;
  mobile?: boolean;
  tablet?: boolean;
  descriptor?: SourceControlProviderDescriptor;
  filterChoices?: ReturnType<typeof pullRequestFilterChoices>;
  testID?: string;
};

const revisionSuffix = (source: PullRequestSource) => (source.revision ? ` @${source.revision.slice(0, 7)}` : "");

const SEARCH_HEIGHT = 32;
const POPUP_MAX_HEIGHT = 512;

const prKey = (pr: ChangeRequest) => `${joinProjectPath(pr.project.owner, pr.project.name)}#${pr.number}`;

export function PullRequestComparisonSelector(props: PullRequestComparisonSelectorProps) {
  const open = signal(false);
  const footerHeight = signal(0);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const descriptor = () => props.descriptor ?? unknownProviderDescriptor(props.comparison.provider ?? "");
  const copy = (key: I18nKey) => template(changeRequestCopy(key, descriptor().terminology.changeRequest));
  const reference = (number: number) => formatChangeRequestReference(descriptor(), number);
  const mobile = () => props.mobile ?? false;
  const sheet = () => mobile() && !(props.tablet ?? false);

  effect(() => {
    if (props.comparison.enabled) return;
    untracked(() => {
      open.set(false);
      props.comparison.setFilter(DEFAULT_PULL_REQUEST_FILTER);
    });
  });

  const changeOpen = (next: boolean) => {
    open.set(next);
    if (next && !props.comparison.loading) void props.comparison.revalidate();
    if (!next) {
      props.comparison.setQuery("");
      props.comparison.setFilter(DEFAULT_PULL_REQUEST_FILTER);
    }
  };

  const label = () => copy("pullRequestComparison.select");
  const selectedLabel = () => {
    const selected = props.comparison.selectedSource;
    return selected ? `${reference(selected.number)}${revisionSuffix(selected)}` : label();
  };
  const isSelected = (pr: ChangeRequest) => {
    const selected = props.comparison.selectedSource;
    return selected?.number === pr.number && selected.sourceRepo?.owner === pr.project.owner && selected.sourceRepo?.repo === pr.project.name;
  };

  const trigger = (tooltip?: () => JSX.Element) => (
    <TooltipView
      tooltip={tooltip?.()}
      testID={partID("trigger")}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ expanded: open() }}
      onPress={sheet() ? () => changeOpen(true) : undefined}
      class={`${dropdownTriggerVariants({ size: mobile() ? "mobile" : "default" })} min-w-0 max-w-48`}
    >
      <DropdownTriggerEdges />
      <Text class="truncate">{selectedLabel()}</Text>
      <Icon name="arrow-down-s" class="size-3.5" />
    </TooltipView>
  );

  const retryButton = (id: string) => (
    <Button testID={partID(id)} variant="outline" size="sm" onPress={() => void props.comparison.refresh()} label={copy("diffView.actions.retry")} />
  );

  const footer = () => {
    const comparison = props.comparison;
    return (
      <>
        {comparison.error ? (
          <Text testID={partID("list-error")} class="px-3 py-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{comparison.error}</Text>
        ) : null}
        {!comparison.error && comparison.incompleteProjectIds.length > 0 ? (
          <View testID={partID("partial")} class="flex-row items-center justify-between gap-2 px-3 py-2">
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{copy("pullRequestComparison.partial")}</Text>
            {retryButton("partial-retry")}
          </View>
        ) : null}
        {comparison.hasMore ? (
          <Button
            testID={partID("load-more")}
            variant="ghost"
            size="sm"
            disabled={comparison.loadingMore}
            onPress={() => void comparison.loadMore()}
            label={comparison.error ? copy("diffView.actions.retry") : copy("session.githubPrPicker.actions.loadMore")}
          />
        ) : null}
      </>
    );
  };

  const maxListHeight = () => {
    const { height } = windowSize();
    const list = mobile() ? Math.min(height * 0.45, scaled(384)) : scaled(POPUP_MAX_HEIGHT - SEARCH_HEIGHT);
    return Math.floor(Math.max(0, Math.min(list, height - scaled(160)) - footerHeight()));
  };

  const picker = () => {
    const comparison = props.comparison;
    const placeholder = copy("session.githubPrPicker.searchPlaceholder");
    const blocked = comparison.loading || (comparison.error !== null && comparison.prs.length === 0 && !comparison.hasMore);
    const prs = open() && !blocked ? comparison.visiblePrs : [];
    const byKey = new Map(prs.map((pr) => [prKey(pr), pr]));
    return (
      <View class="min-h-0 flex-col">
        <Command
          testID={partID("command")}
          class="min-h-0"
          fitContent
          searchClass="h-8 py-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:py-1 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
          listClass={`py-1 pl-1 pr-2.5 max-h-[${maxListHeight()}px]`}
          shouldFilter={false}
          autoFocus={!sheet()}
          query={comparison.query}
          onQueryChange={comparison.setQuery}
          placeholder={placeholder}
          accessibilityLabel={placeholder}
          trailing={<PullRequestFilterButton testID={partID("filter")} comparison={comparison} mobile={sheet()} filterChoices={props.filterChoices} />}
          empty={blocked ? "" : copy("session.githubPrPicker.empty.noPullRequestsFound")}
          items={prs.map((pr) => ({ id: prKey(pr), label: `${reference(pr.number)} ${pr.title}` }))}
          onSelect={(id: string) => {
            const pr = byKey.get(id);
            if (!pr) return;
            comparison.select(pr);
            changeOpen(false);
          }}
          onCancel={() => changeOpen(false)}
          renderItem={(item) => {
            const pr = byKey.get(item.id);
            if (!pr) return <Text>{item.label}</Text>;
            const project = joinProjectPath(pr.project.owner, pr.project.name);
            return (
              <View class={`flex-1 flex-row items-center gap-2 ${mobile() ? "min-h-11" : ""}`}>
                <View class="min-w-0 flex-1">
                  <Text class="truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" tooltip={<Text>{pr.title}</Text>}>{item.label}</Text>
                  <Text class="truncate text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" style={{ direction: "ltr" }}>
                    {`${project} · ${pr.head} → ${pr.base}`}
                  </Text>
                </View>
                {isSelected(pr) ? <Icon testID={partID(`check-${pr.number}`)} name="check" class="size-3.5" /> : null}
              </View>
            );
          }}
        />
        {comparison.loading ? (
          <View testID={partID("loading")} class="flex-row items-center gap-2 p-4">
            <Spinner class="size-4 text-muted-foreground" />
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{copy("session.githubPrPicker.loading.pullRequests")}</Text>
          </View>
        ) : blocked ? (
          <View testID={partID("error")} class="items-center gap-2 p-4">
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{comparison.error ?? ""}</Text>
            {retryButton("retry")}
          </View>
        ) : (
          <View onLayout={({ bounds }) => footerHeight.set(bounds.size.height)}>{footer()}</View>
        )}
      </View>
    );
  };

  return () => {
    if (sheet()) {
      return (
        <>
          {trigger()}
          <MobileOverlayPanel testID={partID("sheet")} open={open()} title={label()} onClose={() => changeOpen(false)}>
            {picker()}
          </MobileOverlayPanel>
        </>
      );
    }
    const selected = props.comparison.selectedSource;
    const tooltip = selected?.sourceRepo ? `${joinProjectPath(selected.sourceRepo.owner, selected.sourceRepo.repo)} ${selectedLabel()}` : label();
    return (
      <DropdownMenu
        testID={props.testID}
        open={open()}
        onOpenChange={(next: boolean) => changeOpen(next)}
        align="start"
        contentClass={`flex max-h-[32rem] w-[32rem] max-w-[${windowSize().width - 32}px] flex-col overflow-hidden p-0`}
        trigger={
          trigger(() => rowTooltip(tooltip, { testID: partID("tooltip"), side: "bottom", sideOffset: 0 }))
        }
      >
        {picker()}
      </DropdownMenu>
    );
  };
}
