import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { IntegrateCommitsSection } from "../../src/ui/integrate-commits-section";
import type { IntegrateCommitsSectionProps } from "../../src/ui/integrate-commits-section";
import {
  fixtureCommits,
  fixtureSummaries,
  integrateCommitsSectionRows,
  integrateFixtureLocale,
} from "../../src/ui/integrate-commits-section.states";
import type { IntegrateCommitsSectionState } from "../../src/ui/integrate-commits-section.states";
import { probe } from "../probe";

function Frame({ state }: { state: IntegrateCommitsSectionState }) {
  const { id, width, direction, props } = state;
  const showAll = signal(state.expanded ?? false);
  let moved = false;
  const computePlan: NonNullable<IntegrateCommitsSectionProps["computeIntegratePlan"]> = async (request) => {
    if (state.planStatus === "pending") return new Promise(() => {});
    if (state.planStatus === "failed") throw new Error("Plan unavailable");
    const commits = moved ? [] : fixtureCommits.slice(0, state.count).map(({ sha }) => sha);
    return { ...request, commits };
  };
  const loadSummaries: NonNullable<IntegrateCommitsSectionProps["getGitCommitSummaries"]> = async (_repo, shas) => (
    state.previewMissing ? [] : fixtureSummaries(shas)
  );
  const integrate: NonNullable<IntegrateCommitsSectionProps["integrateWorktreeCommits"]> = async (plan) => {
    probe(`${id}:move`)();
    if (host.params.result === "failed") throw new Error("Move unavailable");
    if (host.params.result === "busy") return { kind: "busy" };
    if (host.params.result === "conflict") {
      const conflict = integrateCommitsSectionRows[1][0].props.openConflicts[0];
      return { ...conflict, reason: "alreadyOpen" };
    }
    moved = true;
    return { kind: "success", moved: plan.commits.length };
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <IntegrateCommitsSection
        {...props}
        testID={id}
        computeIntegratePlan={computePlan}
        getGitCommitSummaries={loadSummaries}
        integrateWorktreeCommits={integrate}
        setWorktreeMetadata={(metadata) => probe(`${id}:target:${metadata.createdFromBranch}`)()}
        integrationInProgress={state.moving}
        defaultBranchDropdownOpen={state.menuOpen}
        showAllCommits={showAll()}
        onShowAllCommitsChange={(value) => {
          showAll.set(value);
          probe(`${id}:expanded:${value}`)();
        }}
        onConflict={async () => { probe(`${id}:onConflict`)(); }}
        onRefresh={probe(`${id}:onRefresh`)}
      />
    </View>
  );
}

export function IntegrateCommitsSectionFixture() {
  const ready = signal(false);
  void showLocale(integrateFixtureLocale).then(() => ready.set(true));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const only = host.params.case;
  return (
    <View testID="fixture" class={`self-start items-start gap-3 bg-background p-4 text-foreground ${only ? "" : "pb-[188px]"}`}>
      {ready() ? integrateCommitsSectionRows.map((row) => {
        const frames = row.filter(({ id }) => !only || id === `integrate-commits-section-${only}`);
        return frames.length ? <View class="flex-row items-start gap-3">{frames.map((state) => <Frame state={state} />)}</View> : null;
      }) : null}
    </View>
  );
}
