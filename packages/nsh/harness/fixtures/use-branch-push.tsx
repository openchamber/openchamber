import { host, platform, View, signal } from "nsh";

import type { GitPublishTargets } from "@/lib/boundGitNetworkOperation";
import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { useBranchPush } from "../../src/ui/use-branch-push";
import type { BranchPushDeps, BranchPushFailure } from "../../src/ui/use-branch-push";
import {
  USE_BRANCH_PUSH_ID, branchPushContext, branchPushDestinations, branchPushDirection, branchPushError,
  branchPushId, branchPushPlan, branchPushReviewFor, branchPushWidth, useBranchPushScenarios,
} from "../../src/ui/use-branch-push.states";
import type { UseBranchPushScenario } from "../../src/ui/use-branch-push.states";
import { probe } from "../probe";

class FixtureFailure extends Error {
  constructor(readonly failure: BranchPushFailure) {
    super(failure.kind);
  }
}

function Pusher({ scenario }: { scenario: UseBranchPushScenario }) {
  const id = branchPushId(scenario);
  const context = branchPushContext(scenario);
  const destinations = branchPushDestinations(scenario);
  const choosesPublish = scenario === "publish" || scenario === "publish-ready";
  const pending = signal(false);
  let publishSelect: ((targets: GitPublishTargets | null) => void) | undefined;
  let contributorSelect: ((name: string | null) => void) | undefined;
  let running = false;
  const record = (name: string) => probe(`${scenario}:${name}`)();
  const deps: BranchPushDeps = {
    startOperation: () => {
      if (running) return null;
      running = true;
      return {
        onOperation: (read) => record(`operation:${read.operation.operationId}:${read.operation.state}`),
        isCurrent: () => true,
        finish: () => { running = false; record("finish"); },
      };
    },
    classifyFailure: (error) => error instanceof FixtureFailure ? error.failure : { kind: "other" },
    preparePush: async ({ onOperation }) => {
      if (scenario === "fails") throw new Error(branchPushError);
      if (scenario === "pending") throw new FixtureFailure({ kind: "result", description: "pending" });
      if (scenario === "unreported") throw new FixtureFailure({ kind: "message", message: null });
      if (scenario === "stale") throw new FixtureFailure({ kind: "stale" });
      if (choosesPublish) {
        const targets = await new Promise<GitPublishTargets | null>((resolve) => { publishSelect = resolve; pending.set(true); });
        if (!targets) throw new FixtureFailure({ kind: "message", message: t("gitView.publish.cancelled") });
        return async () => record(`pushed:${targets.push.ref}`);
      }
      return async () => {
        if (destinations.kind === "contributor") {
          const name = await new Promise<string | null>((resolve) => { contributorSelect = resolve; pending.set(true); });
          if (name === null) throw new FixtureFailure({ kind: "message", message: null });
        }
        const ref = `refs/heads/${scenario === "tracked" ? "published" : context.status.current}`;
        const operation = branchPushPlan(scenario, ref);
        onOperation({ runtimeKey: context.runtime, operation, availability: "available" });
        record(`pushed:${ref}`);
      };
    },
    reviewPush: async (review, onOperation) => {
      if (scenario === "invalid-review") throw new FixtureFailure({ kind: "review-option-invalid" });
      if (scenario !== "ok") throw new FixtureFailure({ kind: "message", message: t("gitView.publish.noGrants") });
      record(`review:${JSON.stringify(review)}`);
      const operation = branchPushPlan(scenario, `refs/for/${review.target}`);
      onOperation({ runtimeKey: context.runtime, operation, availability: "available" });
    },
    get publishContext() { return choosesPublish && pending() ? context : null; },
    onPublishSelect: (targets) => {
      record(`publish-select:${JSON.stringify(targets)}`);
      pending.set(false);
      publishSelect?.(targets);
      publishSelect = undefined;
    },
    get contributorCandidates() { return pending() && destinations.kind === "contributor" ? destinations.candidates : null; },
    onContributorSelect: (name) => {
      record(`contributor-select:${name}`);
      pending.set(false);
      contributorSelect?.(name);
      contributorSelect = undefined;
    },
  };
  const directory = scenario === "no-directory" ? null : context.directory;
  const { push, pushForReview, dialogs } = useBranchPush(directory, undefined, scenario === "busy" || !directory ? undefined : deps);
  return (
    <View testID={id} class="relative flex-row items-center gap-2" style={{ width: branchPushWidth(scenario), direction: branchPushDirection(scenario) ?? direction() }}>
      <Button testID={`${id}-push`} label={t("gitView.sync.push")} size="sm" disabled={scenario === "disabled"}
        onPress={() => void push().then((done) => record(`result:${done}`))} />
      <Button testID={`${id}-review`} label={t("gitView.change.push.forReview")} size="sm" variant="outline" disabled={scenario === "disabled"}
        onPress={() => void pushForReview(branchPushReviewFor(scenario)).then((done) => record(`review-result:${done}`))} />
      {pending() ? <View testID={`${id}-open`} class="absolute start-0 top-0 size-px pointer-events-none" /> : null}
      {dialogs}
    </View>
  );
}

export function UseBranchPushFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: direction() }}>
      {useBranchPushScenarios.map((scenario) => <Pusher scenario={scenario} />)}
      <Button testID={`${USE_BRANCH_PUSH_ID}-language-${locale()}`} size="sm"
        label={t(locale() === "ar" ? "common.language.english" : "common.language.arabic")}
        onPress={() => void showLocale(locale() === "ar" ? "en" : "ar")} />
      <Toaster rtl={direction() === "rtl"} closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": `${USE_BRANCH_PUSH_ID}-toast` }} />
    </View>
  );
}
