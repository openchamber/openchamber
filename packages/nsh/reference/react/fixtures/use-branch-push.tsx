import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { useBranchPush } from "@/components/views/git/useBranchPush";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import type { GitNetworkOperationPlan, RuntimeAPIs } from "@/lib/api/types";
import { BoundGitNetworkOperationError, GitOperationResultError } from "@/lib/boundGitNetworkOperation";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { PendingGitOperationError } from "@/lib/source-control/git-operation-recovery";

import { createWebAPIs } from "../../../../web/src/api";
import {
  USE_BRANCH_PUSH_ID, branchPushContext, branchPushDestinations, branchPushDirection, branchPushError,
  branchPushId, branchPushPlan, branchPushReviewFor, branchPushWidth, useBranchPushScenarios,
} from "../../../src/ui/use-branch-push.states";
import type { UseBranchPushScenario } from "../../../src/ui/use-branch-push.states";
import { Tagger } from "./tag";

function fixtureAPIs(base: RuntimeAPIs, scenario: UseBranchPushScenario): RuntimeAPIs {
  const context = branchPushContext(scenario);
  let plan: GitNetworkOperationPlan | undefined;
  const getPlan = (id: string) => {
    if (plan?.operationId !== id) throw new Error(id);
    return plan;
  };
  return {
    ...base,
    sourceControl: {
      ...base.sourceControl,
      repositoryBinding: async () => {
        if (scenario === "busy") throw new Error("Repository unavailable");
        return context.bindingRead;
      },
    },
    git: {
      ...base.git,
      getGitStatus: async () => context.status,
      getGitBranches: async () => context.branches,
      listContributorDestinations: async () => {
        if (scenario === "fails") throw new Error(branchPushError);
        if (scenario === "pending") throw new PendingGitOperationError("pending");
        if (scenario === "unreported") throw new GitOperationResultError({
          runtimeKey: context.runtime, operation: branchPushPlan(scenario, "refs/heads/main"), availability: "unavailable",
        });
        if (scenario === "stale") throw new BoundGitNetworkOperationError("stale-runtime");
        return branchPushDestinations(scenario);
      },
      issueContributorDestination: async () => ({
        selectionId: "fixture-selection", provenanceRevision: 1, sourceSha: "a".repeat(40), expiresInMs: 60_000,
      }),
      planNetworkOperation: async (request) => {
        if (request.operation !== "push") throw new Error(request.operation);
        plan = branchPushPlan(scenario, request.destinationRef);
        return plan;
      },
      executeNetworkOperation: async (id) => ({ ...getPlan(id), state: "succeeded" }),
      getNetworkOperation: async (id) => ({ ...getPlan(id), state: "succeeded" }),
    },
  };
}

const tagToast = (root: HTMLElement) => {
  root.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", `${USE_BRANCH_PUSH_ID}-toast`);
};

function Pusher({ scenario }: { scenario: UseBranchPushScenario }) {
  const { t, direction } = useI18n();
  const id = branchPushId(scenario);
  const directory = scenario === "no-directory" ? null : branchPushContext(scenario).directory;
  const { push, pushForReview, dialogs } = useBranchPush(directory, undefined);
  const [pushPending, setPushPending] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  useEffect(() => {
    if (!pushPending) return;
    const check = () => setDialogOpen(Boolean(document.querySelector('[role="dialog"][data-open]')));
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open"] });
    check();
    return () => observer.disconnect();
  }, [pushPending]);
  return (
    <div data-testid={id} dir={branchPushDirection(scenario) ?? direction} className="relative flex items-center gap-2" style={{ width: branchPushWidth(scenario) }}>
      <Button data-testid={`${id}-push`} size="sm" disabled={scenario === "disabled"} onClick={() => {
        setPushPending(scenario === "publish" || scenario === "publish-ready" || scenario === "contributor" || scenario === "contributor-empty");
        void push().finally(() => { setPushPending(false); setDialogOpen(false); });
      }}>{t("gitView.sync.push")}</Button>
      <Button data-testid={`${id}-review`} size="sm" variant="outline" disabled={scenario === "disabled"}
        onClick={() => void pushForReview(branchPushReviewFor(scenario))}>{t("gitView.change.push.forReview")}</Button>
      {dialogOpen ? <span data-testid={`${id}-open`} className="absolute start-0 top-0 size-px pointer-events-none" /> : null}
      {dialogs}
    </div>
  );
}

function RuntimeCase({ base, scenario }: { base: RuntimeAPIs; scenario: UseBranchPushScenario }) {
  const [apis] = useState(() => fixtureAPIs(base, scenario));
  return <RuntimeAPIProvider apis={apis}><Pusher scenario={scenario} /></RuntimeAPIProvider>;
}

function Cases() {
  const { t, direction, locale } = useI18n();
  const [base] = useState(() => createWebAPIs());
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  return (
    <div dir={direction} className="flex w-fit flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      <OverlayContainerContext.Provider value={overlay}>
        {useBranchPushScenarios.map((scenario) => <RuntimeCase key={scenario} base={base} scenario={scenario} />)}
      </OverlayContainerContext.Provider>
      <Button data-testid={`${USE_BRANCH_PUSH_ID}-language-${locale}`} size="sm"
        onClick={() => void useI18nStore.getState().setLocale(locale === "ar" ? "en" : "ar")}>
        {t(locale === "ar" ? "common.language.english" : "common.language.arabic")}
      </Button>
      <Toaster />
      <Tagger apply={tagToast} />
      <div ref={setOverlay} className="contents" />
    </div>
  );
}

export function UseBranchPushFixture() {
  return <I18nProvider><Cases /></I18nProvider>;
}
