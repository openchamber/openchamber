import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnActionsContext, ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { ComposerSlot } from "@/components/chat/column/ComposerSlot";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useMessageSelectionStore } from "@/stores/useMessageSelectionStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { composerSlotHeight, composerSlotStates } from "../../../src/ui/composer-slot.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://composer.test", fetch: () => new Promise<Response>(() => {}) });
const api = createWebAPIs();
const noop = () => {};

function ComposerFrames() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const before = useGlobalSessionsStore.getState().entityById;
    const missingBefore = useFolderPresenceStore.getState().missing;
    const selectionBefore = useMessageSelectionStore.getState().selection;
    const missing = new Set(missingBefore);
    const sessions = new Map(before);
    for (const { props } of composerSlotStates) {
      const id = props.currentSessionId;
      if (!id) continue;
      const directory = props.outsideFolder ? `/${props.outsideFolder.name}` : "";
      const session: Session = {
        id, directory, parentID: "parent", projectID: "fixture", title: id, cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 0, updated: 0 },
        metadata: props.operatorChild ? { openchamber: { kind: "operator-child", parentID: "parent" } } : undefined,
      };
      sessions.set(id, session);
      if (props.outsideFolder?.missing) missing.add(directory);
      if (props.messageSelectionActive) useMessageSelectionStore.getState().begin(id, "prompt:fixture");
    }
    useGlobalSessionsStore.setState({ entityById: sessions });
    useFolderPresenceStore.setState({ missing });
    setReady(true);
    return () => {
      useGlobalSessionsStore.setState({ entityById: before });
      useFolderPresenceStore.setState({ missing: missingBefore });
      useMessageSelectionStore.setState({ selection: selectionBefore });
    };
  }, []);

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready && composerSlotStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height: composerSlotHeight, position: "relative", display: "flex", flexDirection: "column" }}>
            <ChatColumnActionsContext.Provider value={{ pinned: props.pinned ?? false, openSession: noop, openTimelineDialog: noop, focusInput: noop }}>
              <ChatColumnSessionContext.Provider value={{ sessionId: props.currentSessionId, directory: props.directory ?? null }}>
                <ComposerSlot
                  {...props}
                  attachComposerSlot={noop}
                  onResumeToLatest={noop}
                  onStatusOverlayNode={noop}
                  scrollToBottomOnSend={noop}
                />
              </ChatColumnSessionContext.Provider>
            </ChatColumnActionsContext.Provider>
          </div>
        ))}
      </div>
      <Tagger apply={(root) => {
        for (const { id } of composerSlotStates) {
          const slot = root.querySelector(`[data-testid="${id}-frame"] [data-composer-slot]`);
          slot?.setAttribute("data-testid", id);
          const stop = Array.from(slot?.querySelectorAll("[data-composer-transient] button") ?? [])
            .find((button) => button.getAttribute("aria-label") === t("chat.chatInput.actions.stopGeneratingAria"));
          stop?.setAttribute("data-testid", `${id}-read-only-stop`);
        }
      }} />
    </>
  );
}

export function ComposerSlotFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory="">
            <ComposerFrames />
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
