import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { Icon } from "@/components/icon/Icon";
import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";
import { UserMessageBody } from "@/components/chat/message/body/UserMessageBody";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import {
  userMessageBodyStates,
  userMessageExtraAction,
  userMessageHandlers,
  userMessageProps,
  type UserMessageBodyState,
} from "../../../src/ui/body-user-message-body.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const apis = createWebAPIs();
const noop = () => undefined;
const only = userMessageBodyStates.find(({ id }) => id === new URLSearchParams(location.search).get("state"));

let activeState: UserMessageBodyState | null = only ?? null;
const activate = (state: UserMessageBodyState) => () => {
  activeState = state;
};

function StateFrame({ state }: { state: UserMessageBodyState }) {
  const { id, width, direction, options } = state;
  const handlers = new Set(userMessageHandlers(options));
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }} onPointerDownCapture={activate(state)} onFocusCapture={activate(state)}>
      <ChatSurfaceContext.Provider value={options.surface ?? "default"}>
        <UserMessageBody
          {...userMessageProps(options)}
          onShowPopup={noop}
          onCopyMessage={handlers.has("copy") ? noop : undefined}
          onSaveAsSnippet={handlers.has("snippet") ? noop : undefined}
          onSelectMessages={handlers.has("select") ? noop : undefined}
          onToggleContextPin={handlers.has("pin") ? noop : undefined}
          onFork={handlers.has("fork") ? noop : undefined}
          onRevert={handlers.has("revert") ? noop : undefined}
          extraActions={options.extra ? [{ ...userMessageExtraAction, icon: <Icon name="file-copy" className="h-4 w-4" />, onSelect: noop }] : undefined}
        />
      </ChatSurfaceContext.Provider>
    </div>
  );
}

function Frame() {
  const { t } = useI18n();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [sync] = useState(() => {
    const directory = "/fixture/project";
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:user-message-body";
    return {
      childStores, directory, runtimeKey,
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json({}) }),
      messageLoader: new SessionMessageLoader(childStores, { sdk: { getSessionMessages: async () => ({ items: [] }) }, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    useUIStore.setState({ collapsibleUserMessages: true, timeFormatPreference: "24h", userMessageRenderingMode: "plain" });
    return () => sync.messageLoader.dispose();
  }, [sync]);

  const labels = {
    revert: t("chat.messageBody.actions.revertAria"),
    copy: t("chat.messageBody.actions.copyMessageAria"),
    more: t("chat.messageBody.actions.moreActions"),
  };
  const menuLabels = (pinned: boolean) => [
    ["save-as-snippet", t("snippets.quickCreate.action")],
    ["select-messages", t("chat.messageSelection.action")],
    ["pin-context", t(pinned ? "chat.messageBody.actions.unpinContext" : "chat.messageBody.actions.pinContext")],
    ["fork", t("chat.messageBody.actions.fork")],
    ["copy", t("chat.messageBody.actions.copyMessage")],
    ["revert", t("chat.messageBody.actions.revert")],
    [userMessageExtraAction.id, userMessageExtraAction.label],
  ];

  const tag = (root: HTMLElement) => {
    for (const state of only ? [only] : userMessageBodyStates) {
      const { id } = state;
      const frame = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
      if (!frame) continue;
      const set = (element: Element | null | undefined, name: string) => element?.setAttribute("data-testid", name);
      set(frame.querySelector('[class~="group/message"]'), id);
      set(frame.querySelector("[data-user-message-actions]"), `${id}-actions`);
      set(frame.querySelector("[data-user-message-actions] > div"), `${id}-action-buttons`);
      set(frame.querySelector("[data-user-message-actions] span[aria-label]"), `${id}-timestamp`);
      set(frame.querySelector(`button[aria-label="${CSS.escape(labels.revert)}"]`), `${id}-revert`);
      set(frame.querySelector(`button[aria-label="${CSS.escape(labels.copy)}"]`), `${id}-copy`);
      set(frame.querySelector(`button[aria-label="${CSS.escape(labels.more)}"]`), `${id}-more`);
      set(frame.querySelector('[class~="group/message"] button[aria-expanded]'), `${id}-toggle`);
      const content = frame.querySelector('[class~="group/message"] > div.leading-relaxed');
      set(content, `${id}-content`);
      const footer = content?.nextElementSibling;
      set(footer, `${id}-footer`);
      set(footer?.querySelector("span[title]"), `${id}-lead-return`);
    }
    const state = activeState;
    if (!state) return;
    const prefix = state.id;
    const items = menuLabels(state.options.pinned ?? false);
    for (const control of document.querySelectorAll('[role="menuitem"], [data-slot="mobile-sheet-row"], button')) {
      const text = control.textContent?.trim();
      for (const [key, label] of items) {
        if (text !== label) continue;
        const inMenu = control.getAttribute("role") === "menuitem";
        control.setAttribute("data-testid", `${prefix}-${inMenu ? "menu" : "sheet"}-${key}`);
      }
    }
  };

  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <div ref={setPortal} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
        {portal ? (
          <OverlayContainerContext.Provider value={portal}>
            <SyncRuntimeContext.Provider value={sync}>
              <SyncContext.Provider value={sync}>
                <Tagger apply={tag} />
                {(only ? [only] : userMessageBodyStates).map((state) => <StateFrame key={state.id} state={state} />)}
              </SyncContext.Provider>
            </SyncRuntimeContext.Provider>
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function BodyUserMessageBodyFixture() {
  return <LogoProviders><RuntimeAPIContext.Provider value={apis}><Frame /></RuntimeAPIContext.Provider></LogoProviders>;
}
