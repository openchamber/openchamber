import { host, platform, View } from "nsh";

import { IntegrateCommitsDialog } from "../../src/ui/integrate-commits-dialog";
import {
  INTEGRATE_FRAME,
  integrateBranches,
  integrateCommits,
  integrateDirectory,
  integrateInputs,
  integrateStateOf,
  integrateSummaries,
} from "../../src/ui/integrate-commits-dialog.states";
import { probe } from "../probe";

export function IntegrateCommitsDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const inputs = integrateInputs(integrateStateOf(String(host.params.state ?? "")));
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={INTEGRATE_FRAME}>
      <IntegrateCommitsDialog
        testID="integrate"
        open={inputs.open}
        onOpenChange={(open) => probe(`integrate:open:${open}`)()}
        directory={integrateDirectory}
        source={inputs.source}
        conflicts={inputs.conflicts}
        onReloadConflicts={() => {
          probe("integrate:reload")();
          return Promise.resolve();
        }}
        localBranches={integrateBranches}
        defaultTargetBranch="main"
        refreshKey={0}
        onRefresh={probe("integrate:refresh")}
        section={{
          computeIntegratePlan: async (request) => {
            probe(`integrate:plan:${request.sourceBranch}`)();
            return { ...request, commits: integrateCommits.map(({ sha }) => sha) };
          },
          getGitCommitSummaries: async (_directory, shas) => integrateSummaries(shas),
          integrateWorktreeCommits: async (plan) => {
            probe("integrate:move")();
            return { kind: "success", moved: plan.commits.length };
          },
          setWorktreeMetadata: (metadata) => probe(`integrate:target:${metadata.createdFromBranch}`)(),
        }}
        conflictCard={{
          currentSessionId: null,
          abortIntegrate: async (state) => {
            probe(`integrate:abort:${state.tempWorktreePath}`)();
            return { kind: "aborted" };
          },
          continueIntegrate: async (state) => {
            probe(`integrate:continue:${state.tempWorktreePath}`)();
            return { kind: "success", moved: 1 };
          },
          listIntegrateConflicts: async () => [...inputs.conflicts],
        }}
      />
    </View>
  );
}
