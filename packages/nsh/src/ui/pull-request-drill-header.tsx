import { Text } from "nsh";

import type { PullRequestSource } from "@/lib/diff/pullRequestDiff";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { ChangeRequest } from "@/lib/source-control/types";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { GitDrillHeader } from "./git-drill-header";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

export type PullRequestDrillHeaderProps = {
  source: PullRequestSource;
  entry: ChangeRequest | null;
  reference: string;
  term: ChangeRequestTerm;
  refreshing: boolean;
  focusOnMount: boolean;
  onFocused: () => void;
  onBack: () => void;
  onRefresh: () => void;
  revisionSuffix?: (source: PullRequestSource) => string;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function PullRequestDrillHeader(props: PullRequestDrillHeaderProps) {
  const refreshLabel = () => t("session.githubIssuePicker.actions.refresh");
  const title = () =>
    `${props.reference}${props.revisionSuffix?.(props.source) ?? ""}${props.entry ? ` ${props.entry.title}` : ""}`;
  const meta = () => {
    const entry = props.entry;
    if (entry) {
      return <Text testID={part(props.testID, "meta")} class="truncate" style={{ writingDirection: "ltr" }}>{`${entry.head} → ${entry.base}`}</Text>;
    }
    const repo = props.source.sourceRepo;
    return repo ? (
      <Text testID={part(props.testID, "meta")} class="truncate" style={{ writingDirection: "ltr" }}>{joinProjectPath(repo.owner, repo.repo)}</Text>
    ) : null;
  };
  return (
    <GitDrillHeader
      testID={props.testID}
      backLabel={t("contextPanel.actions.backToPanel", {
        panel: translate(changeRequestCopy("session.githubIntegration.tabs.pullRequests", props.term)),
      })}
      onBack={props.onBack}
      focusOnMount={props.focusOnMount}
      onFocused={props.onFocused}
      title={title()}
      meta={meta()}
      actions={(
        <Tooltip side="bottom" sideOffset={6} content={<Text>{refreshLabel()}</Text>} triggerClass="shrink-0">
          <Button
            testID={part(props.testID, "refresh")}
            variant="ghost"
            size="sm"
            disabled={props.refreshing}
            class="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground"
            accessibilityLabel={refreshLabel()}
            onPress={props.onRefresh}
          >
            <Icon name="refresh" class="size-4" />
          </Button>
        </Tooltip>
      )}
    />
  );
}
