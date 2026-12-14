import { signal, Text, View } from "nsh";

import type { IntegrateConflict } from "@/lib/git/integrateWorktreeCommits";
import type { WorktreeMetadata } from "@/types/worktree";
import { t } from "../lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { IntegrateCommitsSection } from "./integrate-commits-section";
import type { IntegrateCommitsSectionProps } from "./integrate-commits-section";
import { IntegrateConflictCard } from "./integrate-conflict-card";
import type { IntegrateConflictCardProps } from "./integrate-conflict-card";

export type IntegrateSectionInputs = Pick<IntegrateCommitsSectionProps, "computeIntegratePlan" | "getGitCommitSummaries" |
  "integrateWorktreeCommits" | "setWorktreeMetadata" | "integrationInProgress" | "showAllCommits" | "onShowAllCommitsChange">;
export type IntegrateConflictInputs = Omit<IntegrateConflictCardProps, "conflict" | "directory" | "onActed" | "onSettled" | "testID">;

export type IntegrateCommitsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  directory: string;
  source: { repoRoot: string; sourceBranch: string; worktreeMetadata: WorktreeMetadata } | null;
  conflicts: readonly IntegrateConflict[];
  onReloadConflicts: () => Promise<void>;
  localBranches: string[];
  defaultTargetBranch: string;
  refreshKey: number;
  onRefresh: () => void;
  section?: IntegrateSectionInputs;
  conflictCard?: IntegrateConflictInputs;
  testID?: string;
};

export function IntegrateCommitsDialog(props: IntegrateCommitsDialogProps) {
  const settled = signal(0);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const settle = () => {
    settled.set(settled() + 1);
    props.onRefresh();
  };
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent testID={props.testID} class="max-w-2xl min-h-[416px]">
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("gitView.integrate.title")}</DialogTitle>
          <If when={props.source} else={<View testID={id("description")} />}>
            {(source) => (
              <DialogDescription testID={id("description")} class="font-mono">
                {`${source().sourceBranch} → ${props.defaultTargetBranch}`}
              </DialogDescription>
            )}
          </If>
        </DialogHeader>
        <If when={props.source}>
          {(source) => (
            <Each of={[source().worktreeMetadata.path]}>
              {() => (
                <IntegrateCommitsSection
                  {...props.section}
                  testID={id("section")}
                  repoRoot={source().repoRoot}
                  sourceBranch={source().sourceBranch}
                  worktreeMetadata={source().worktreeMetadata}
                  localBranches={props.localBranches}
                  defaultTargetBranch={props.defaultTargetBranch}
                  openConflicts={props.conflicts.filter((conflict) => conflict.state.sourceBranch === source().sourceBranch)}
                  onConflict={props.onReloadConflicts}
                  refreshKey={props.refreshKey + settled()}
                  showHeader={false}
                  onRefresh={props.onRefresh}
                />
              )}
            </Each>
          )}
        </If>
        <If when={props.conflicts.length > 0}>
          <View testID={id("conflicts")} class="flex flex-col gap-3">
            <Each of={[...props.conflicts]} key={(conflict) => conflict.state.tempWorktreePath}>
              {(conflict) => (
                <IntegrateConflictCard
                  {...props.conflictCard}
                  testID={id(`conflict-${conflict().state.tempWorktreePath.split("/").at(-1) ?? ""}`)}
                  conflict={conflict()}
                  directory={props.directory}
                  onActed={props.onReloadConflicts}
                  onSettled={settle}
                />
              )}
            </Each>
          </View>
        </If>
        <If when={!props.source && props.conflicts.length === 0}>
          <Text testID={id("empty")} class="text-[12.5px] leading-[18px] text-muted-foreground">{t("gitView.integrate.noCommitsToMove")}</Text>
        </If>
      </DialogContent>
    </Dialog>
  );
}
