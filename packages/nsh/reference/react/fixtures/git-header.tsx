import { useCallback, useState } from "react";

import { ContextPanelHeaderSlotProvider } from "@/components/layout/contextPanelHeaderSlot";
import { GitHeader } from "@/components/views/git/GitHeader";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { GIT_HEADER_ATTENTION_KEY, GIT_HEADER_DIRECTORY, GIT_HEADER_PROVIDERS, gitHeaderApplicability, gitHeaderFrames } from "../../../src/ui/git-header.states";
import type { GitHeaderState } from "../../../src/ui/git-header.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;
const frames = gitHeaderFrames(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));

if (frames.length === 1 && frames[0]?.mobile) {
  const width = frames[0].width;
  const matchMedia = window.matchMedia.bind(window);
  Object.defineProperty(window, "innerWidth", { configurable: true, get: () => width });
  const touch = (query: string): MediaQueryList => ({
    matches: true, media: query, onchange: null,
    addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop, dispatchEvent: () => false,
  });
  window.matchMedia = (query: string) => (query === "(pointer: coarse)" || query === "(hover: none)" ? touch(query) : matchMedia(query));
}

const registerProviders = () => {
  const providers = [...GIT_HEADER_PROVIDERS];
  useSourceControlProviderRegistry.setState({ ordered: providers, byId: new Map(providers.map((entry) => [entry.id, entry])), status: "ready", holdsList: true });
  return true;
};

type Translate = ReturnType<typeof useI18n>["t"];
type MessageKey = Parameters<Translate>[0];

const MENU_ITEMS: Array<[MessageKey, string]> = [
  ["gitView.stashes.title", "stashes"],
  ["gitView.header.updateBranch", "update-branch"],
  ["gitView.integrate.title", "reintegrate"],
  ["chat.work.reviewHint.aiReview", "review-item"],
  ["walkthrough.action.open", "walkthrough-item"],
  ["gitView.context.configure", "configure"],
];

function tagOpenMenu(root: HTMLElement, translate: Translate) {
  const trigger = root.querySelector<HTMLElement>('header button[aria-expanded="true"]');
  const id = trigger?.closest("header")?.getAttribute("data-testid");
  const menu = root.querySelector('[role="menu"]');
  if (!trigger || !id || !menu) return;
  const identityMenu = trigger.getAttribute("data-testid") === `${id}-identity`;
  let identityIndex = 0;
  for (const item of menu.querySelectorAll('[role="menuitem"]')) {
    const text = item.textContent ?? "";
    const known = MENU_ITEMS.find(([key]) => translate(key) === text);
    if (known) item.setAttribute("data-testid", `${id}-${known[1]}`);
    else if (identityMenu) item.setAttribute("data-testid", `${id}-identity-identity-${identityIndex++}`);
    else item.setAttribute("data-testid", `${id}-open-repository`);
  }
}

function tagHeaders(root: HTMLElement, translate: Translate) {
  for (const state of frames) {
    const header = root.querySelector(`[data-testid="${state.id}-frame"] > header`);
    if (!header) continue;
    header.setAttribute("data-testid", state.id);
    header.querySelector("[data-git-header-pickers]")?.setAttribute("data-testid", `${state.id}-pickers`);
    header.children[1]?.setAttribute("data-testid", `${state.id}-actions`);
    header.querySelector("[data-git-header-repository]")?.setAttribute("data-testid", `${state.id}-repository`);
    header.children[0]?.lastElementChild?.querySelector("button")?.setAttribute("data-testid", `${state.id}-identity`);
    header.children[1]?.querySelector(".rounded-md.border")?.setAttribute("data-testid", `${state.id}-upstream`);
    header.querySelector(`button[aria-label="${translate("gitView.header.repositoryViews")}"]`)?.setAttribute("data-testid", `${state.id}-repository-views`);
    const prWrapper = header.children[1]?.firstElementChild;
    if (prWrapper?.classList.contains("shrink-0")) prWrapper.querySelector("button")?.setAttribute("data-testid", `${state.id}-pull-request`);
  }
  tagOpenMenu(root, translate);
}

function TagAll() {
  const { t } = useI18n();
  const apply = useCallback((root: HTMLElement) => tagHeaders(root, t), [t]);
  return <Tagger apply={apply} />;
}

function Case({ state: s }: { state: GitHeaderState }) {
  const { t } = useI18n();
  return (
    <GitHeader
      directory={s.directory ?? GIT_HEADER_DIRECTORY}
      status={s.status}
      localBranches={["main", "feature/sidebar-badges"]}
      remoteBranches={["origin/main"]}
      branchInfo={undefined}
      syncAction={null}
      remotes={s.remotes ?? []}
      identityApplicability={gitHeaderApplicability(s)}
      reviewSubmitting={s.reviewSubmitting ?? false}
      onFetch={noop}
      onPull={noop}
      onSync={noop}
      onPublish={noop}
      onChooseSyncTargets={noop}
      onRemoveRemote={noop}
      removingRemoteName={null}
      onCheckoutBranch={noop}
      onCreateBranch={async () => undefined}
      activeIdentityProfile={s.activeIdentity}
      availableIdentities={s.identities}
      onSelectIdentity={noop}
      isApplyingIdentity={s.applying ?? false}
      identityAttention={s.attention ? t(GIT_HEADER_ATTENTION_KEY) : null}
      onConfigureRepository={noop}
      isWorktreeMode={s.worktree ?? false}
      onOpenStashes={s.menus ? noop : undefined}
      onOpenUpdateBranch={s.menus ? noop : undefined}
      onOpenReintegrateCommits={s.menus ? noop : undefined}
      onStartReview={s.menus ? noop : undefined}
      onOpenWalkthrough={s.menus ? noop : undefined}
      pullRequest={s.pullRequest ?? null}
      pullRequestProvider="github"
      prChecks={s.prChecks ?? null}
      pullRequestStack={s.pullRequestStack ?? null}
      onOpenPullRequest={noop}
      repositoryName={s.repositoryName ?? null}
      repositoryOptions={s.repositoryOptions ?? null}
      repositoryRoot={GIT_HEADER_DIRECTORY}
      onSelectRepository={noop}
    />
  );
}

function Panel({ state }: { state: GitHeaderState }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <div ref={setSlot} data-testid={`${state.id}-slot`} className="flex h-10 min-w-0 items-stretch border-b border-edge-muted" />
      {slot ? <ContextPanelHeaderSlotProvider value={slot}><Case state={state} /></ContextPanelHeaderSlotProvider> : null}
    </>
  );
}

export function GitHeaderFixture() {
  useState(registerProviders);
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <TagAll />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {frames.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              {state.panel ? <Panel state={state} /> : <Case state={state} />}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
