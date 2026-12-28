import { platform, Scroll, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { ProjectRepository, RepositoryFileAction } from "@/lib/projectRepositories";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { FileTreeChevron } from "./file-tree-row-parts";
import { Icon } from "./icon";
import { TooltipContent, TooltipView } from "./tooltip";

export type RepositoryListing = {
  shown: readonly ProjectRepository[];
  clean: readonly ProjectRepository[];
  unread: readonly ProjectRepository[];
  incomplete: boolean;
  discoveryFailed: boolean;
  directories: readonly string[];
  active: ProjectRepository | null;
  onActivate: (directory: string) => void;
  onAction: (directory: string, action: RepositoryFileAction) => void;
  onRetry: (directory: string) => void;
  onRetryDiscovery: () => void;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const ROW_CLASS = `group relative h-[1.625rem] w-full min-w-0 flex-row items-center rounded-md ${META}`;
const TOGGLE_CLASS = "size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover";
const PICK_CLASS = "min-w-0 flex-1 flex-row items-center gap-1.5 self-stretch";
const NESTED_ROW_CLASS = "ps-6";
const hoverPointer = platform.idiom !== "phone" && platform.idiom !== "pad";

const rowFill = (active: boolean) => (active
  ? "text-foreground hover:bg-interactive-hover"
  : "text-foreground/90 hover:bg-interactive-hover hover:text-foreground");

const tip = (text: string) => <TooltipContent><Text>{text}</Text></TooltipContent>;
const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function Dot() {
  return <Text accessibilityElementsHidden class="shrink-0 text-muted-foreground/60">{"·"}</Text>;
}

function RepositoryName(props: { repository: ProjectRepository; strong?: boolean }) {
  return (
    <Text
      class={cx("min-w-0 shrink truncate", props.strong ? "text-[14px] leading-[20px] font-semibold" : META)}
      style={{ writingDirection: "ltr" }}
    >
      {props.repository.label}
    </Text>
  );
}

function RepositoryFacts(props: { repository: ProjectRepository }): JSX.Element {
  const { branch, ahead, behind } = props.repository;
  return (
    <>
      {branch ? (
        <>
          <Dot />
          <Text class={cx("min-w-0 shrink truncate text-muted-foreground", META)} style={{ writingDirection: "ltr" }}>{branch}</Text>
        </>
      ) : null}
      {ahead > 0 || behind > 0 ? (
        <Text class={cx("shrink-0 tabular-nums text-muted-foreground", MICRO)}>{t("gitView.sync.syncCounts", { behind, ahead })}</Text>
      ) : null}
    </>
  );
}

export type RepositoryRowProps = {
  repository: ProjectRepository;
  shownCount?: number;
  expanded: boolean;
  follows: boolean;
  onToggle: (directory: string) => void;
  onActivate: (directory: string) => void;
  onStageAll?: () => void;
  testID?: string;
};

export function RepositoryRow(props: RepositoryRowProps) {
  return () => {
    const { repository } = props;
    const count = props.shownCount ?? repository.files.length;
    const changed = count === 1
      ? t("gitView.repositories.changedFilesSingle", { count })
      : t("gitView.repositories.changedFilesPlural", { count });
    const stageAllLabel = t("gitView.repositories.stageAllIn", { name: repository.label });
    const onStageAll = props.onStageAll;
    return (
      <View
        testID={props.testID}
        tooltip={tip(repository.directory)}
        class={cx(ROW_CLASS, props.follows && "mt-2", rowFill(repository.isActive))}
      >
        {count > 0 ? (
          <View
            testID={part(props.testID, "toggle")}
            role="button"
            focusable
            accessibilityState={{ expanded: props.expanded }}
            accessibilityLabel={props.expanded
              ? t("gitView.repositories.hideFilesAria", { name: repository.label })
              : t("gitView.repositories.showFilesAria", { name: repository.label })}
            onPress={() => props.onToggle(repository.directory)}
            class={TOGGLE_CLASS}
          >
            <FileTreeChevron expanded={props.expanded} />
          </View>
        ) : <View accessibilityElementsHidden class="size-6 shrink-0" />}
        <View
          testID={part(props.testID, "pick")}
          role="button"
          focusable
          accessibilityState={{ selected: repository.isActive }}
          onPress={() => props.onActivate(repository.directory)}
          class={PICK_CLASS}
        >
          <Icon name="git-repository" class={cx("size-3.5 shrink-0", repository.isActive ? "text-primary-text" : "text-muted-foreground")} />
          <RepositoryName repository={repository} strong />
          <RepositoryFacts repository={repository} />
          <View class="min-w-2 flex-1" />
          {repository.files.length > 0 ? (
            <Text
              testID={part(props.testID, "count")}
              accessibilityLabel={changed}
              tooltip={tip(changed)}
              class={cx(
                "shrink-0 pe-2 tabular-nums text-muted-foreground",
                MICRO,
                onStageAll && hoverPointer && "transition-opacity group-hover:opacity-0 group-has-focus-visible:opacity-0",
              )}
            >
              {count}
            </Text>
          ) : (
            <Text class={cx("shrink-0 pe-2 text-muted-foreground", MICRO)}>{t("gitView.repositories.noChanges")}</Text>
          )}
        </View>
        {onStageAll ? (
          <TooltipView
            closeOnLift
            testID={part(props.testID, "stage-all")}
            role="button"
            focusable
            accessibilityLabel={stageAllLabel}
            tooltip={tip(stageAllLabel)}
            onPress={onStageAll}
            class={cx(
              "size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-opacity hover:text-foreground focus-visible:bg-interactive-hover",
              hoverPointer && "absolute end-1 opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 focus-visible:opacity-100",
            )}
          >
            <Icon name="add" class="size-3.5" />
          </TooltipView>
        ) : null}
      </View>
    );
  };
}

function UnreadRepositoryRow(props: { repository: ProjectRepository; onRetry: (directory: string) => void; testID?: string }) {
  return () => {
    const { repository } = props;
    const detail = repository.read.kind === "unreadable" ? repository.read.message : repository.directory;
    return (
      <View testID={props.testID} tooltip={tip(detail)} class={cx(ROW_CLASS, NESTED_ROW_CLASS, "gap-1.5")}>
        <RepositoryName repository={repository} />
        <Dot />
        <Text class={cx("min-w-0 flex-1 truncate text-status-error", META)}>{t("gitView.repositories.couldNotRead")}</Text>
        <Button
          testID={part(props.testID, "retry")}
          variant="ghost"
          size="xs"
          class="me-1 shrink-0"
          onPress={() => props.onRetry(repository.directory)}
          label={t("gitView.empty.retryDiscovery")}
        />
      </View>
    );
  };
}

function CleanRepositoriesRow(props: {
  repositories: readonly ProjectRepository[];
  followsOthers: boolean;
  onActivate: (directory: string) => void;
  testID?: string;
}) {
  const expanded = signal(false);
  let toggle: ViewRef | undefined;
  return () => {
    const count = props.repositories.length;
    if (count === 0) return null;
    const single = count === 1;
    const label = props.followsOthers
      ? single
        ? t("gitView.repositories.moreWithoutChangesSingle", { count })
        : t("gitView.repositories.moreWithoutChangesPlural", { count })
      : single
        ? t("gitView.repositories.withoutChangesSingle", { count })
        : t("gitView.repositories.withoutChangesPlural", { count });
    return (
      <View testID={props.testID} class="mt-2">
        <View
          testID={part(props.testID, "toggle")}
          role="button"
          focusable
          accessibilityState={{ expanded: expanded() }}
          ref={(node) => { toggle = node; }}
          onPress={() => {
            expanded.set(!expanded());
            toggle?.focus();
          }}
          class={cx(ROW_CLASS, "text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:bg-interactive-hover")}
        >
          <View class="size-6 shrink-0 items-center justify-center"><FileTreeChevron expanded={expanded()} /></View>
          <Text class={cx("min-w-0 shrink truncate pe-2", META)}>{label}</Text>
        </View>
        {expanded() ? props.repositories.map((repository, index) => (
          <View
            testID={part(props.testID, `row-${index}`)}
            role="button"
            focusable
            accessibilityState={{ selected: repository.isActive }}
            onPress={() => props.onActivate(repository.directory)}
            class={cx(ROW_CLASS, NESTED_ROW_CLASS, "gap-1.5 pe-2", rowFill(repository.isActive))}
          >
            <Icon name="git-repository" class={cx("size-3.5 shrink-0", repository.isActive ? "text-primary-text" : "text-muted-foreground")} />
            <RepositoryName repository={repository} />
            <RepositoryFacts repository={repository} />
          </View>
        )) : null}
      </View>
    );
  };
}

export function RepositoryListEnd(props: { listing: RepositoryListing; testID?: string }) {
  return () => {
    const { listing } = props;
    return (
      <>
        {listing.unread.map((repository, index) => (
          <UnreadRepositoryRow testID={part(props.testID, `unread-${index}`)} repository={repository} onRetry={listing.onRetry} />
        ))}
        <CleanRepositoriesRow
          testID={part(props.testID, "clean")}
          repositories={listing.clean}
          followsOthers={listing.shown.length > 0 || listing.unread.length > 0}
          onActivate={listing.onActivate}
        />
        {listing.incomplete ? (
          <View testID={part(props.testID, "incomplete")} class="px-2 py-1.5">
            <Text class={cx("text-muted-foreground", META)}>{t("gitView.repositories.searchIncomplete")}</Text>
          </View>
        ) : null}
        {listing.discoveryFailed ? (
          <View testID={part(props.testID, "failed")} class={cx(ROW_CLASS, "mt-1.5 gap-1.5 ps-2")}>
            <Text class={cx("min-w-0 flex-1 truncate text-muted-foreground", META)}>{t("gitView.repositories.searchFailed")}</Text>
            <Button
              testID={part(props.testID, "retry-discovery")}
              variant="ghost"
              size="xs"
              class="me-1 shrink-0"
              onPress={listing.onRetryDiscovery}
              label={t("gitView.empty.retryDiscovery")}
            />
          </View>
        ) : null}
      </>
    );
  };
}

export function RepositoryPickList(props: { listing: RepositoryListing; testID?: string }) {
  return () => (
    <Scroll testID={props.testID} class="min-h-0 flex-auto px-2.5 pt-1">
      {props.listing.shown.map((repository, index) => (
        <RepositoryRow
          testID={part(props.testID, `row-${index}`)}
          repository={repository}
          expanded={false}
          follows={index > 0}
          onToggle={props.listing.onActivate}
          onActivate={props.listing.onActivate}
        />
      ))}
      <RepositoryListEnd testID={props.testID} listing={props.listing} />
    </Scroll>
  );
}
