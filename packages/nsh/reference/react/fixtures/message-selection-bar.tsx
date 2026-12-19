import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { MessageSelectionBar } from "@/components/chat/messageSelection/MessageSelectionBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { ComposerRecordingSlotContext, publishComposerRecording } from "@/lib/dictation/composerRecording";
import { I18nProvider } from "@/lib/i18n";
import { useMessageSelectionStore } from "@/stores/useMessageSelectionStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { MESSAGE_SELECTION_KEYS, MESSAGE_SELECTION_RECORDING, MESSAGE_SELECTION_RECORDING_ID, MESSAGE_SELECTION_SESSION, messageSelectionBarStates } from "../../../src/ui/message-selection-bar.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://selection.test", fetch: () => new Promise<Response>(() => {}) });
let prepared = false;
const only = new URLSearchParams(location.search).get("case");
const noop = () => undefined;

function prepare() {
  if (prepared) return;
  prepared = true;
  const [first, ...rest] = MESSAGE_SELECTION_KEYS;
  const store = useMessageSelectionStore.getState();
  store.begin(MESSAGE_SELECTION_SESSION, first);
  for (const key of rest) useMessageSelectionStore.getState().toggle(MESSAGE_SELECTION_SESSION, key);
  publishComposerRecording({
    ownerId: MESSAGE_SELECTION_RECORDING_ID,
    slotId: MESSAGE_SELECTION_RECORDING_ID,
    view: MESSAGE_SELECTION_RECORDING,
    actions: { finish: noop, cancel: noop, retry: noop, discard: noop, acceptPartial: noop, subscribeLevel: () => noop },
  });
}

function tagParts(root: HTMLElement) {
  for (const { id } of messageSelectionBarStates) {
    const bar = root.querySelector(`[data-testid="${id}"]`);
    if (!bar) continue;
    const buttons = [...bar.querySelectorAll(":scope > button")];
    const names = ["cancel", "markdown", "image"];
    [buttons[0], ...buttons.slice(-2)].forEach((button, index) => button?.setAttribute("data-testid", `${id}-${names[index]}`));
    bar.querySelector(":scope > span[aria-live]")?.setAttribute("data-testid", `${id}-count`);
  }
}

export function MessageSelectionBarFixture() {
  prepare();
  const [api] = useState(() => createWebAPIs());
  return (
    <SyncProvider sdk={sdk} directory="/repo">
      <I18nProvider>
        <ThemeSystemProvider><TooltipProvider>
          <RuntimeAPIContext.Provider value={api}>
            <PortalsInFixture />
            <Tagger apply={tagParts} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {messageSelectionBarStates.filter(({ id }) => !only || id === only).map(({ id, width, direction, props }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <Tag id={id}>
                    <ComposerRecordingSlotContext.Provider value={id}>
                      <MessageSelectionBar {...props} />
                    </ComposerRecordingSlotContext.Provider>
                  </Tag>
                </div>
              ))}
            </div>
          </RuntimeAPIContext.Provider>
        </TooltipProvider></ThemeSystemProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
