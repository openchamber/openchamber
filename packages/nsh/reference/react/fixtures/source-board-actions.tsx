import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";

import { DedicatedMobileAppProvider } from "@/apps/mobileAppContext";
import { Icon } from "@/components/icon/Icon";
import { branchActionsFor } from "@/components/sourceBoard/branchAction";
import { claimChangeRequestWrite } from "@/components/sourceBoard/changeRequestWrites";
import {
  SourceBoardActions,
  SourceBoardPullLinks,
  SourceBoardReviewDraft,
  SourceBoardStateMenuItems,
} from "@/components/sourceBoard/SourceBoardActions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import type { ChangeRequestLiveSummary, SourceControlAPI } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { ChangeRequestReviewStateResult, SourceControlIdentity } from "@/lib/source-control/types";
import { trackedItemKey } from "@/lib/trackedItems/model";
import type { TrackedThread } from "@/lib/trackedItems/model";
import { useTrackedItemsStore } from "@/stores/useTrackedItemsStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import { createWebAPIs } from "../../../../web/src/api";

import {
  sourceBoardActionsMenuItems,
  sourceBoardActionsStates,
  sourceBoardCapabilitiesOf,
  sourceBoardContextOf,
  sourceBoardDescriptorOf,
  sourceBoardDescriptors,
  sourceBoardPullLinksStates,
  sourceBoardReviewDraftStates,
  sourceBoardStateMenuItemIds,
  sourceBoardStateMenuStates,
} from "../../../src/ui/source-board-actions.states";
import type { SourceBoardActionsState } from "../../../src/ui/source-board-actions.states";

const providerOf = (state: { item: SourceBoardActionsState["item"] }) => (state.item.source === "repository" ? state.item.reference.provider : "github");
const pullOf = (state: { item: SourceBoardActionsState["item"] }) =>
  state.item.source === "repository" && state.item.reference.kind === "pull" ? state.item.reference : null;

function seedStores() {
  useSourceControlProviderRegistry.setState({
    byId: new Map(sourceBoardDescriptors.map((descriptor) => [descriptor.id, descriptor])),
    ordered: sourceBoardDescriptors,
    status: "ready",
    holdsList: true,
  });
  const runtimeKey = getRuntimeKey();
  for (const state of sourceBoardActionsStates) {
    const pull = pullOf(state);
    if (!pull) continue;
    if (state.busy) claimChangeRequestWrite(pull, state.busy);
    if (!state.liveMerge || !state.context) continue;
    const context = sourceBoardContextOf(state.id, pull.provider);
    const item: TrackedThread<"pull"> = {
      provider: context.provider,
      instance: context.instance,
      accountId: context.accountId,
      kind: "pull",
      owner: pull.sourceRepo.owner,
      repo: pull.sourceRepo.repo,
      number: pull.number,
    };
    const summary: ChangeRequestLiveSummary = {
      owner: pull.sourceRepo.owner,
      repo: pull.sourceRepo.repo,
      number: pull.number,
      isInMergeQueue: state.liveMerge.isInMergeQueue ?? false,
      mergeQueueEntry: state.liveMerge.position != null ? { state: "QUEUED", position: state.liveMerge.position } : null,
      autoMergeRequest: state.liveMerge.autoMerge ? { enabledAt: "2026-01-01T00:00:00Z", mergeMethod: "squash" } : null,
      state: "open",
      draft: false,
      title: pull.title,
      mergeable: true,
      mergeableState: "clean",
      checks: null,
    };
    useTrackedItemsStore.getState().apply(runtimeKey, [{ key: trackedItemKey(item), record: { type: "pull", item, state: summary, fetchedAt: Date.now() } }]);
  }
}

const capabilitiesByDirectory = new Map(
  [...sourceBoardActionsStates, ...sourceBoardStateMenuStates].flatMap((state) =>
    state.capabilities ? [[`/work/${state.id}`, sourceBoardCapabilitiesOf(providerOf(state), state.capabilities)] as const] : [],
  ),
);

const reviewByDirectory = new Map(
  sourceBoardReviewDraftStates.map((state): [string, ChangeRequestReviewStateResult] => [
    `/work/${state.id}`,
    {
      connected: true,
      viewerIsAuthor: false,
      headSha: state.pull.headSha,
      draft:
        state.draftAuthors.length > 0
          ? {
              id: `${state.id}-review`,
              body: "",
              comments: state.draftAuthors.map((login, index) => ({
                id: `${state.id}-comment-${index}`,
                path: "src/app.ts",
                side: "new",
                line: index + 1,
                startLine: null,
                body: "Draft",
                author: login ? { login } : null,
              })),
            }
          : null,
      threads: [],
      truncated: false,
    },
  ]),
);

function fixtureSourceControl(base: SourceControlAPI): SourceControlAPI {
  return {
    ...base,
    capabilities: (identity: SourceControlIdentity & { directory?: string }) => {
      const capabilities = identity.directory ? capabilitiesByDirectory.get(identity.directory) : undefined;
      return capabilities ? Promise.resolve(capabilities) : new Promise(() => undefined);
    },
    changeRequestReviewState: (context) => {
      const review = reviewByDirectory.get(context.directory);
      return review ? Promise.resolve(review) : new Promise(() => undefined);
    },
  };
}

const setId = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tagActions(fixture: HTMLElement) {
  for (const state of sourceBoardActionsStates) {
    const root = fixture.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    setId(root, state.id);
    const start = root.firstElementChild;
    const startIn = state.startIn ? start?.firstElementChild : null;
    setId(startIn, `${state.id}-start-in`);
    const mergeGroup = start?.querySelector(":scope > div.shrink-0");
    const mergeButtons = Array.from(mergeGroup?.querySelectorAll("button") ?? []);
    setId(mergeButtons[0], `${state.id}-merge`);
    setId(mergeButtons[1], `${state.id}-merge-method`);
    for (const span of Array.from(start?.querySelectorAll(":scope > span:not(.inline-flex)") ?? [])) {
      if (span === startIn) continue;
      setId(span, span.className.includes("max-w-[16rem]") ? `${state.id}-submit-note` : `${state.id}-waiting`);
    }
    const pull = pullOf(state);
    const waiting = Boolean(state.liveMerge && state.context);
    const branchActions = state.context
      ? branchActionsFor(pull, sourceBoardDescriptorOf(providerOf(state)).features, { waitingMerge: waiting, branchWriteAccess: state.branchWriteAccess })
      : [];
    const rest = [...(waiting ? ["cancel-merge"] : []), ...branchActions.map((action) => `branch-${action}`), "stack-on-top"];
    Array.from(start?.querySelectorAll(":scope > span.inline-flex > button") ?? []).forEach((button, index) => setId(button, `${state.id}-${rest[index]}`));
    setId(root.querySelector(":scope > button"), `${state.id}-attach`);
  }
}

function tagLinks(fixture: HTMLElement) {
  for (const state of sourceBoardPullLinksStates) {
    const root = fixture.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    setId(root, state.id);
    const buttons = Array.from(root.querySelectorAll("button"));
    setId(buttons[0], `${state.id}-changes`);
    setId(buttons[1], `${state.id}-walkthrough`);
  }
  for (const state of sourceBoardReviewDraftStates) {
    setId(fixture.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild, state.id);
  }
}

function tagOpenMenu(fixture: HTMLElement) {
  const trigger = fixture.querySelector('button[aria-expanded="true"]')?.getAttribute("data-testid") ?? "";
  const content = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
  if (!trigger || !content) return;
  const items = (role: string) => Array.from(content.querySelectorAll<HTMLElement>(`[role="${role}"]`));
  const action = sourceBoardActionsStates.find((state) => trigger === `${state.id}-attach` || trigger === `${state.id}-merge-method`);
  const menu = sourceBoardStateMenuStates.find((state) => trigger === `${state.id}-trigger`);
  if (action && trigger === `${action.id}-attach`) {
    setId(content, `${action.id}-attach-menu`);
    sourceBoardActionsMenuItems(action).forEach((item, index) => setId(items("menuitem")[index], `${action.id}-${item}`));
  } else if (action) {
    setId(content, `${action.id}-merge-methods`);
    (action.capabilities?.mergeMethods ?? []).forEach((method, index) => setId(items("menuitemradio")[index], `${action.id}-merge-method-${method}`));
  } else if (menu) {
    setId(content, `${menu.id}-menu`);
    sourceBoardStateMenuItemIds(menu).forEach((item, index) => setId(items("menuitem")[index], `${menu.id}-item-${item}`));
  } else {
    return;
  }
  let portal: HTMLElement = content;
  while (portal.parentElement && portal.parentElement !== document.body) portal = portal.parentElement;
  if (portal.parentElement === document.body && portal !== fixture) fixture.append(portal);
}

let confirmOwner = "";

function tagConfirm(fixture: HTMLElement) {
  const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!popup || !confirmOwner) return;
  const id = `${confirmOwner}-confirm`;
  setId(popup, `${id}-popup`);
  setId(popup.querySelector('[data-slot="dialog-header"]'), `${id}-header`);
  setId(popup.querySelector('[data-slot="dialog-title"]'), `${id}-title`);
  setId(popup.querySelector('[data-slot="dialog-description"]'), `${id}-message`);
  setId(popup.querySelector('[data-slot="dialog-footer"]'), `${id}-footer`);
  const buttons = popup.querySelectorAll<HTMLElement>('[data-slot="dialog-footer"] button');
  setId(buttons[0], `${id}-decline`);
  setId(buttons[1], `${id}-action`);
  let portal: HTMLElement = popup;
  while (portal.parentElement && portal.parentElement !== document.body) portal = portal.parentElement;
  if (portal.parentElement === document.body && portal !== fixture) fixture.append(portal);
}

function Tags() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const run = () => {
      observer.disconnect();
      tagActions(fixture);
      tagLinks(fixture);
      tagOpenMenu(fixture);
      tagConfirm(fixture);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "class"] });
    };
    const remember = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      const id = target?.closest("button[data-testid]")?.getAttribute("data-testid") ?? "";
      const owner = /^(.*)-(merge|branch-rebase)$/.exec(id)?.[1];
      if (owner) confirmOwner = owner;
    };
    const observer = new MutationObserver(run);
    document.addEventListener("click", remember, true);
    run();
    return () => {
      observer.disconnect();
      document.removeEventListener("click", remember, true);
    };
  }, []);
  return null;
}

const project = { id: "project-app", path: "/work/app" };
const mobileActions = {
  openChanges: () => undefined,
  openFiles: () => undefined,
  openSourceBoard: () => undefined,
  openPlan: () => undefined,
  openReceivedPage: () => undefined,
};

function Frame(props: { id: string; width: number; direction: "ltr" | "rtl"; children: ReactNode }) {
  return (
    <div dir={props.direction} data-testid={`${props.id}-frame`} style={{ width: props.width }}>
      {props.children}
    </div>
  );
}

function syncRuntime() {
  const childStores = new ChildStoreManager();
  const runtimeKey = getRuntimeKey();
  return {
    childStores,
    runtimeKey,
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => "", subscribe: () => () => undefined },
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  };
}

export function SourceBoardActionsFixture() {
  const [runtime] = useState(syncRuntime);
  useEffect(() => () => runtime.messageLoader.dispose(), [runtime]);
  const [apis] = useState(() => {
    seedStores();
    const web = createWebAPIs();
    return { ...web, sourceControl: fixtureSourceControl(web.sourceControl) };
  });
  return (
    <I18nProvider>
      <RuntimeAPIProvider apis={apis}><SyncRuntimeContext.Provider value={runtime}>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <Tags />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {sourceBoardActionsStates.map((state) => (
              <Frame key={state.id} id={state.id} width={state.width} direction={state.direction}>
                <SourceBoardActions
                  item={state.item}
                  project={state.project}
                  context={state.context ? sourceBoardContextOf(state.id, providerOf(state)) : null}
                  worktreeAvailable={state.worktreeAvailable}
                  onStartWorktree={() => undefined}
                  onChanged={() => undefined}
                  onStartOnTop={state.stackOnTop ? () => undefined : undefined}
                  startIn={state.startIn ? <span className="typography-meta text-muted-foreground">main</span> : undefined}
                  stack={state.stack ?? null}
                  submitRequirements={state.submitRequirements}
                  submitRequirementsUnreadable={state.submitRequirementsUnreadable}
                  mergeable={state.mergeable ?? null}
                  branchWriteAccess={state.branchWriteAccess}
                />
              </Frame>
            ))}
            {sourceBoardStateMenuStates.map((state) => (
              <Frame key={state.id} id={state.id} width={state.width} direction={state.direction}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" aria-label={state.id} data-testid={`${state.id}-trigger`}>
                      <Icon name="more-2" className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    <SourceBoardStateMenuItems
                      item={state.item}
                      context={sourceBoardContextOf(state.id, providerOf(state))}
                      writeAccess={state.writeAccess}
                      onChanged={() => undefined}
                    />
                  </DropdownMenuContent>
                </DropdownMenu>
              </Frame>
            ))}
            {sourceBoardPullLinksStates.map((state) => {
              const links = (
                <SourceBoardPullLinks
                  pull={state.pull}
                  project={project}
                  repository={null}
                  context={sourceBoardContextOf(state.id, state.pull.provider)}
                  projectOwnsDirectory={() => false}
                  currentDirectory={undefined}
                />
              );
              return (
                <Frame key={state.id} id={state.id} width={state.width} direction={state.direction}>
                  {state.mobile ? <DedicatedMobileAppProvider actions={mobileActions}>{links}</DedicatedMobileAppProvider> : links}
                </Frame>
              );
            })}
            {sourceBoardReviewDraftStates.map((state) => (
              <Frame key={state.id} id={state.id} width={state.width} direction={state.direction}>
                <SourceBoardReviewDraft
                  pull={state.pull}
                  project={project}
                  repository={null}
                  context={sourceBoardContextOf(state.id, state.pull.provider)}
                  projectOwnsDirectory={() => false}
                  currentDirectory={undefined}
                />
              </Frame>
            ))}
          </div>
        </TooltipProvider>
      </SyncRuntimeContext.Provider></RuntimeAPIProvider>
    </I18nProvider>
  );
}
