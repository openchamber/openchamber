import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { GitPanelSyncActions } from "@/components/views/git/GitPanelSyncActions";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { opencodeClient } from "@/lib/opencode/client";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { gitPanelSyncActionsLocale, gitPanelSyncActionsStates } from "../../../src/ui/git-panel-sync-actions.states";
import type { GitPanelSyncActionsState } from "../../../src/ui/git-panel-sync-actions.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

const directory = "/worktree/project";
const spaceDirectory = "/spaces/012345abcdef/project";
const ignore = () => undefined;

function tag(el: Element | null | undefined, id: string) {
  el?.setAttribute("data-testid", id);
}

function tagTooltip(trigger: Element | null | undefined, id: string) {
  if (!trigger?.hasAttribute("data-popup-open")) return;
  const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
  tag(popup, id);
}

function tagControls({ id, props }: GitPanelSyncActionsState) {
  const control = document.querySelector(`[data-testid="${id}"]`);
  const [primary, trigger] = control?.querySelectorAll("button") ?? [];
  tag(primary, `${id}-primary`);
  tag(trigger, `${id}-trigger`);

  const primaryAnchor = primary?.closest("[data-slot='tooltip-trigger']");
  if (primaryAnchor !== primary && primaryAnchor?.hasAttribute("tabindex")) tag(primaryAnchor, `${id}-primary-tooltip-trigger`);
  tagTooltip(primaryAnchor, `${id}-primary-tooltip`);
  tagTooltip(trigger?.closest("[data-slot='tooltip-trigger']"), `${id}-trigger-tooltip`);

  const menuID = trigger?.getAttribute("aria-controls");
  const menu = menuID ? document.getElementById(menuID) : null;
  if (!menu || trigger?.getAttribute("aria-expanded") !== "true") return;
  tag(menu, `${id}-menu`);
  const [push, pull, ...fetchItems] = menu.querySelectorAll('[role="menuitem"]');
  tag(push, `${id}-push`);
  tag(pull, `${id}-pull`);
  props.remotes.forEach(({ name }, index) => {
    const item = fetchItems[index];
    tag(item, `${id}-fetch-${name}`);
    const remove = item?.querySelector("button");
    tag(remove, `${id}-remove-${name}`);
    tagTooltip(remove?.closest("[data-slot='tooltip-trigger']"), `${id}-remove-${name}-tooltip`);
  });
}

function TagSyncControls() {
  useLayoutEffect(() => {
    const update = () => gitPanelSyncActionsStates.forEach(tagControls);
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "aria-controls", "data-popup-open", "data-open"],
    });
    update();
    return () => observer.disconnect();
  }, []);
  return null;
}

function SyncFrame({ state }: { state: GitPanelSyncActionsState }) {
  const { id, width, direction, props, inSpace, canRemoveRemote } = state;
  const [removingRemoteName, setRemovingRemoteName] = useState(props.removingRemoteName);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width }}>
      <DirectionProvider direction={direction}>
        <ChatColumnSessionContext.Provider value={{ sessionId: id, directory: inSpace ? spaceDirectory : directory }}>
          <Tag id={id}>
            <GitPanelSyncActions
              {...props}
              removingRemoteName={removingRemoteName}
              onFetch={ignore}
              onPull={ignore}
              onSync={ignore}
              onPublish={ignore}
              onChooseSyncTargets={ignore}
              onRemoveRemote={canRemoveRemote ? (remote) => setRemovingRemoteName(remote.name) : undefined}
            />
          </Tag>
        </ChatColumnSessionContext.Provider>
      </DirectionProvider>
    </div>
  );
}

export function GitPanelSyncActionsFixture() {
  const [sync] = useState(() => {
    useI18nStore.setState({ locale: gitPanelSyncActionsLocale, dictionary: french });
    useContextWindowStore.setState({ followedDirectory: null });
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:git-panel-sync-actions";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => ignore },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {[gitPanelSyncActionsStates.slice(0, 10), gitPanelSyncActionsStates.slice(10)].map((states) => (
            <div key={states[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {states.map((state) => <SyncFrame key={state.id} state={state} />)}
            </div>
          ))}
        </div>
        <TagSyncControls />
        <PortalsInFixture />
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
