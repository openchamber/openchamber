import { signal, Text, View } from "nsh";

import type { SourceControlReadContext } from "@/lib/api/types";
import type { PullRequestStackLayer } from "@/lib/source-control/types";

import { BranchPullRequestPreview } from "../../src/ui/branch-pull-request-preview";
import type { BranchPullRequestPreviewProps } from "../../src/ui/branch-pull-request-preview";
import { branchChecks, branchPreviewContext, branchPreviewDetail, branchPreviewDirectory, branchPreviewProvider, branchPreviewReference, branchPreviewRequest, branchPreviewStack, branchPreviewStates } from "../../src/ui/branch-pull-request-preview.states";
import type { BranchPreviewState } from "../../src/ui/branch-pull-request-preview.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

export function BranchPullRequestPreviewFixture() {
  const state = signal<BranchPreviewState>("ready");
  const detail = (): BranchPullRequestPreviewProps["detail"] => {
    const current = state();
    if (current === "error") return { status: "error", error: "Review host unavailable" };
    if (current === "loading") return { status: "loading" };
    return { status: "ready", value: branchPreviewDetail(current) };
  };
  const note = (value: string) => probe(value)();
  return <View testID="fixture" class="self-start gap-3 bg-background p-4">
    <View class="flex-row flex-wrap gap-1">
      {branchPreviewStates.map((item) => <Button testID={`branch-state-${item}`} size="xs" variant="ghost" onPress={() => state.set(item)}><Text>{item}</Text></Button>)}
    </View>
    <View testID="branch-pull-frame" style={{ width: state() === "rtl" ? 315 : 560, height: 650, direction: state() === "rtl" ? "rtl" : "ltr" }}>
      <BranchPullRequestPreview directory={branchPreviewDirectory(state())} context={branchPreviewContext(state())} changeRequest={branchPreviewRequest(state())}
        reference={branchPreviewReference(state())} statusStack={branchPreviewStack} detail={detail()}
        now={1775045100000} ownProject={state() === "foreign" ? null : { id: "fixture", path: branchPreviewDirectory(state()) }}
        onChanged={async () => note("changed")} refreshDetail={async () => note("detail")}
        refreshProviderReads={async () => note("provider")}
        saveText={async ({ title, body }) => note(`save:${title}:${body}`)}
        onSelectRevision={(sha) => note(`revision:${sha ?? "latest"}`)}
        checks={{ descriptor: branchPreviewProvider, entry: { result: { ci: { summary: branchChecks, runs: [] } }, hasCIDetails: true, isLoading: false, error: null },
          ensure: (context: SourceControlReadContext, number: number) => note(`checks:${context.repositoryId}:${number}`) }}
        previewHost={{ sourceControlProvider: () => branchPreviewProvider, onOpenStackLayer: (layer: PullRequestStackLayer) => note(`layer:${layer.number}:${layer.url}`) }}
      />
    </View>
  </View>;
}
