import * as React from "react";

import { ReferenceReviews } from "@/components/references/ReferenceReviews";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";

import { authStatusOf, contextOf, descriptorOf, dismissReceipt, referenceOf, referenceReviewsStates } from "../../../src/ui/reference-reviews.states";
import { PortalsInFixture } from "./portals";

const noop = () => undefined;

// SAFETY: ReviewerRows reads only sourceControl.changeRequestDismissReview from the runtime APIs; the fixture gives that one call.
const runtimeApis = { sourceControl: { changeRequestDismissReview: () => Promise.resolve(dismissReceipt) } } as RuntimeAPIs;

let seeded = false;
function seedStores() {
  if (seeded) return;
  seeded = true;
  const acting = referenceReviewsStates.filter((state) => state.dismiss !== undefined || state.provider !== undefined);
  useSourceControlProviderRegistry.setState({ byId: new Map(acting.map((state) => [descriptorOf(state).id, descriptorOf(state)])) });
  useSourceControlAuthStore.setState({
    entries: Object.fromEntries(acting.map((state) => [getSourceControlAuthKey(contextOf(state)), { status: authStatusOf(state), isLoading: false, hasChecked: true }])),
  });
}

function tagRows(root: HTMLElement) {
  for (const state of referenceReviewsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    const decision = frame.querySelector("dd");
    if (state.pull?.reviewDecision && decision) decision.setAttribute("data-testid", `${state.id}-decision`);
    const reviewers = Array.from(frame.querySelectorAll("dd")).at(-1)?.firstElementChild;
    if (!reviewers || !reviewers.matches(".flex-wrap")) continue;
    reviewers.setAttribute("data-testid", `${state.id}-reviewers`);
    for (const row of Array.from(reviewers.children)) {
      const login = (state.pull?.reviews ?? []).map((review) => review.author?.login).concat([...(state.pull?.reviewerStates ?? []), ...(state.pull?.reviewers ?? [])].map((person) => person.login))
        .find((name) => name && (row.textContent ?? "").includes(name));
      if (!login) continue;
      row.setAttribute("data-testid", `${state.id}-${login}`);
      row.querySelector("button")?.setAttribute("data-testid", `${state.id}-${login}-actions`);
    }
  }
}

let lastTrigger: string | null = null;

const MENU_ITEMS: ReadonlyArray<[string, string]> = [
  ["references.picker.preview.review.dismiss", "dismiss"],
  ["references.picker.preview.review.restore", "restore"],
  ["references.picker.preview.review.withdraw", "withdraw"],
];

function tagPortals(t: (key: string) => string) {
  if (!lastTrigger) return;
  const owner = lastTrigger.replace(/-actions$/, "");
  const stateId = referenceReviewsStates.find((state) => owner.startsWith(`${state.id}-`))?.id;
  for (const item of Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"]'))) {
    const suffix = MENU_ITEMS.find(([key]) => item.textContent?.trim() === t(key))?.[1];
    if (suffix) item.setAttribute("data-testid", `${owner}-${suffix}`);
  }
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog || !stateId) return;
  dialog.setAttribute("data-testid", `${stateId}-dismiss-dialog`);
  const buttons = Array.from(dialog.querySelectorAll("button")).filter((button) => button.textContent?.trim());
  buttons.find((button) => button.textContent?.trim() === t("dialog.common.actions.cancel"))?.setAttribute("data-testid", `${stateId}-dismiss-dialog-cancel`);
  buttons.find((button) => button.textContent?.trim() === t("references.picker.preview.review.dismiss"))?.setAttribute("data-testid", `${stateId}-dismiss-dialog-confirm`);
}

function PortalTagger() {
  const { t } = useI18n();
  React.useLayoutEffect(() => {
    const remember = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-testid$="-actions"]') : null;
      const id = target?.getAttribute("data-testid");
      if (id) lastTrigger = id;
    };
    const run = () => {
      observer.disconnect();
      tagPortals(t);
      observer.observe(document.body, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    document.addEventListener("pointerdown", remember, true);
    document.addEventListener("focusin", remember, true);
    run();
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", remember, true);
      document.removeEventListener("focusin", remember, true);
    };
  }, [t]);
  return null;
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagRows(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ReferenceReviewsFixture() {
  seedStores();
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={runtimeApis}>
          <PortalsInFixture />
          <Tagger />
          <PortalTagger />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
            {referenceReviewsStates.map((state) => (
              <dl key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1" style={{ width: state.width }}>
                <ReferenceReviews
                  pull={state.pull}
                  reference={referenceOf(state)}
                  reviewersControl={state.reviewersControl ? <span data-testid={`${state.id}-control`}>+</span> : undefined}
                  actions={state.actions ? { context: contextOf(state), onChanged: noop } : undefined}
                />
              </dl>
            ))}
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
