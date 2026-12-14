import { Text, View } from "nsh";
import type { ViewRef } from "nsh";

import type { ProjectRepository } from "@/lib/projectRepositories";

import { Button } from "./button";
import { FileTreeChevron } from "./file-tree-row-parts";
import { t } from "../lib/i18n";

const ROW_CLASS = "min-h-11 w-full min-w-0 flex-row items-center gap-2 rounded-md px-2 active:bg-interactive-hover";
const ACTIVE_CLASS = "bg-interactive-selection text-interactive-selection-foreground";
const NAME_CLASS = "min-w-0 truncate text-[13.5px] leading-[20px]";
const FACT_CLASS = "min-w-0 shrink truncate text-[12.5px] leading-[18px] text-muted-foreground";
const META_CLASS = "text-[12.5px] leading-[18px]";

const rowID = (testID: string | undefined, directory: string, part?: string) =>
  testID ? `${testID}-${directory.split("/").filter(Boolean).pop() ?? directory}${part ? `-${part}` : ""}` : undefined;

function RepositoryFacts(props: { repository: ProjectRepository; testID?: string }) {
  const { branch, ahead, behind } = props.repository;
  return (
    <>
      {branch ? (
        <View class="min-w-0 shrink" style={{ direction: "ltr" }}>
          <Text testID={props.testID ? `${props.testID}-branch` : undefined} class={FACT_CLASS}>
            {branch}
          </Text>
        </View>
      ) : null}
      {ahead > 0 || behind > 0 ? (
        <Text testID={props.testID ? `${props.testID}-sync` : undefined} class="shrink-0 text-[12px] leading-[17px] tabular-nums text-muted-foreground">
          {t("gitView.sync.syncCounts", { behind, ahead })}
        </Text>
      ) : null}
    </>
  );
}

function RepositoryName(props: { label: string; bold?: boolean; testID?: string }) {
  return (
    <View class="min-w-0 shrink" style={{ direction: "ltr" }}>
      <Text testID={props.testID} class={`${NAME_CLASS} ${props.bold ? "font-semibold" : ""}`}>
        {props.label}
      </Text>
    </View>
  );
}

export type MobileRepositoryRowProps = {
  repository: ProjectRepository;
  shownCount: number;
  active: boolean;
  onActivate: (directory: string) => void;
  testID?: string;
};

export function MobileRepositoryRow(props: MobileRepositoryRowProps) {
  const changed = () =>
    props.shownCount === 1
      ? t("gitView.repositories.changedFilesSingle", { count: props.shownCount })
      : t("gitView.repositories.changedFilesPlural", { count: props.shownCount });
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.repository.label}
      accessibilityState={{ selected: props.active }}
      onPress={() => props.onActivate(props.repository.directory)}
      class={`${ROW_CLASS} ${props.active ? ACTIVE_CLASS : ""}`}
    >
      <RepositoryName testID={part("name")} label={props.repository.label} bold />
      <RepositoryFacts repository={props.repository} testID={props.testID} />
      <View class="min-w-2 flex-1" />
      {props.repository.files.length > 0 ? (
        <Text testID={part("count")} accessibilityLabel={changed()} class={`shrink-0 ${META_CLASS} tabular-nums text-muted-foreground`}>
          {String(props.shownCount)}
        </Text>
      ) : (
        <Text testID={part("no-changes")} class={`shrink-0 ${META_CLASS} text-muted-foreground`}>
          {t("gitView.repositories.noChanges")}
        </Text>
      )}
    </View>
  );
}

function MobileUnreadRepositoryRow(props: { repository: ProjectRepository; onRetry: (directory: string) => void; testID?: string }) {
  const id = () => rowID(props.testID, props.repository.directory);
  return (
    <View testID={id()} class="min-h-11 w-full min-w-0 flex-row items-center gap-2 px-2">
      <RepositoryName label={props.repository.label} bold />
      <Text class={`min-w-0 flex-1 truncate ${META_CLASS} text-status-error`}>{t("gitView.repositories.couldNotRead")}</Text>
      <Button
        testID={id() ? `${id()}-retry` : undefined}
        variant="outline"
        size="sm"
        class="shrink-0"
        onPress={() => props.onRetry(props.repository.directory)}
        label={t("gitView.empty.retryDiscovery")}
      />
    </View>
  );
}

function MobileCleanRepositories(props: {
  repositories: readonly ProjectRepository[];
  followsOthers: boolean;
  activeDirectory: string;
  expanded: boolean;
  onToggle: () => void;
  onActivate: (directory: string) => void;
  testID?: string;
}) {
  let opening = false;
  const revealWhenOpened = (node: ViewRef) => {
    if (!opening) return;
    opening = false;
    node.reveal({ vertical: "nearest" });
  };
  const label = () => {
    const count = props.repositories.length;
    const single = count === 1;
    if (props.followsOthers) {
      return single ? t("gitView.repositories.moreWithoutChangesSingle", { count }) : t("gitView.repositories.moreWithoutChangesPlural", { count });
    }
    return single ? t("gitView.repositories.withoutChangesSingle", { count }) : t("gitView.repositories.withoutChangesPlural", { count });
  };
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    if (props.repositories.length === 0) return null;
    return (
      <View testID={part("clean")}>
        <View
          testID={part("clean-toggle")}
          role="button"
          accessibilityState={{ expanded: props.expanded }}
          onPress={() => {
            opening = !props.expanded;
            props.onToggle();
          }}
          class={`${ROW_CLASS} text-muted-foreground`}
        >
          <FileTreeChevron expanded={props.expanded} />
          <Text class="min-w-0 truncate text-[13.5px] leading-[20px]">{label()}</Text>
        </View>
        {props.expanded ? (
          <View ref={revealWhenOpened}>
            {props.repositories.map((repository) => {
              const active = repository.directory === props.activeDirectory;
              const id = rowID(props.testID, repository.directory);
              return (
                <View
                  testID={id}
                  role="button"
                  accessibilityLabel={repository.label}
                  accessibilityState={{ selected: active }}
                  onPress={() => props.onActivate(repository.directory)}
                  class={`${ROW_CLASS} ps-7 ${active ? ACTIVE_CLASS : ""}`}
                >
                  <RepositoryName label={repository.label} />
                  <RepositoryFacts repository={repository} testID={id} />
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    );
  };
}

export type MobileRepositoryListEndProps = {
  clean: readonly ProjectRepository[];
  unread: readonly ProjectRepository[];
  incomplete: boolean;
  discoveryFailed: boolean;
  followsOthers: boolean;
  activeDirectory: string;
  cleanExpanded: boolean;
  onToggleClean: () => void;
  onActivate: (directory: string) => void;
  onRetry: (directory: string) => void;
  onRetryDiscovery: () => void;
  testID?: string;
};

export function MobileRepositoryListEnd(props: MobileRepositoryListEndProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <>
      {props.unread.map((repository) => (
        <MobileUnreadRepositoryRow repository={repository} onRetry={props.onRetry} testID={props.testID} />
      ))}
      <MobileCleanRepositories
        testID={props.testID}
        repositories={props.clean}
        followsOthers={props.followsOthers}
        activeDirectory={props.activeDirectory}
        expanded={props.cleanExpanded}
        onToggle={props.onToggleClean}
        onActivate={props.onActivate}
      />
      {props.incomplete ? (
        <Text testID={part("incomplete")} class={`px-2 py-2 ${META_CLASS} text-muted-foreground`}>
          {t("gitView.repositories.searchIncomplete")}
        </Text>
      ) : null}
      {props.discoveryFailed ? (
        <View testID={part("search-failed")} class="min-h-11 w-full min-w-0 flex-row items-center gap-2 px-2">
          <Text class={`min-w-0 flex-1 truncate ${META_CLASS} text-muted-foreground`}>{t("gitView.repositories.searchFailed")}</Text>
          <Button testID={part("retry-discovery")} variant="outline" size="sm" class="shrink-0" onPress={props.onRetryDiscovery} label={t("gitView.empty.retryDiscovery")} />
        </View>
      ) : null}
    </>
  );
}
