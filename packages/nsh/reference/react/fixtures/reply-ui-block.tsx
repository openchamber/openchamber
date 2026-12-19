import { useLayoutEffect, useState } from "react";

import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { uiBlockKey } from "@/components/chat/uiBlocks/answer";
import { UI_BLOCK_ANSWER_METADATA_KEY } from "@/lib/uiBlockReply";
import { ReplyUiBlock } from "@/components/chat/uiBlocks/ReplyUiBlock";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import type { ThemeContextValue } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getDefaultTheme } from "@/lib/theme/themes";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { replyDirectory, replyUiBlockColumns, replyUiBlockStates, seedReplyDrafts } from "../../../src/ui/reply-ui-block.states";
import { Tagger } from "./tag";

function setupSync() {
  const runtimeKey = getRuntimeKey();
  const childStores = new ChildStoreManager();
  const message: Record<string, Message[]> = {};
  for (const { props } of replyUiBlockStates) {
    if (!props.reply || !props.answered) continue;
    const { sessionId, messageId } = props.reply;
    message[sessionId] = [{
      id: `${sessionId}-answer`, sessionID: sessionId, role: "synthetic", time: { created: 1 }, text: "Recorded reply",
      metadata: {
        [UI_BLOCK_ANSWER_METADATA_KEY]: { messageId, block: uiBlockKey(props.code), answer: props.answered },
      },
    }];
  }
  childStores.ensureChild(replyDirectory, { bootstrap: false }).setState({ message });
  seedReplyDrafts(sessionStorage, runtimeKey);
  return {
    childStores,
    runtimeKey,
    directory: replyDirectory,
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => replyDirectory, subscribe: () => () => undefined },
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  };
}

function markTextHosts(root: HTMLElement) {
  for (const { id } of replyUiBlockStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    if (!frame) continue;
    const hosts = new Set<HTMLElement>();
    const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() && node.parentElement) hosts.add(node.parentElement);
    }
    if (hosts.size > 1) {
      for (const host of hosts) if (host !== frame) host.setAttribute("data-testid", "");
    }
  }
}

export function ReplyUiBlockFixture() {
  const [sync] = useState(setupSync);
  const [ready, setReady] = useState(false);
  const dark = document.documentElement.style.colorScheme === "dark";
  // SAFETY: The reply block and the plain Markdown in this fixture read only currentTheme.
  const theme = { currentTheme: getDefaultTheme(dark) } as ThemeContextValue;

  useLayoutEffect(() => {
    void loadMarkdownRendererModule().then(() => setReady(true));
    const resume = opencodeClient.resumeWithSyntheticInput;
    const attempts = new Set<string>();
    opencodeClient.resumeWithSyntheticInput = async ({ sessionId }) => {
      const state = replyUiBlockStates.find(({ id }) => id === sessionId);
      if (state?.delivery === "pending") await new Promise<void>(() => {});
      if (state?.delivery === "failure" && !attempts.has(sessionId)) {
        attempts.add(sessionId);
        throw new Error("Fixture delivery failed");
      }
    };
    return () => {
      opencodeClient.resumeWithSyntheticInput = resume;
      sync.messageLoader.dispose();
      sync.childStores.disposeAll();
    };
  }, [sync]);

  return (
    <I18nProvider>
      <ThemeSystemContext.Provider value={theme}>
        <SyncRuntimeContext.Provider value={sync}>
          <SyncContext.Provider value={sync}>
            {ready && <div style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: 16 }}>
              <Tagger apply={markTextHosts} />
              {replyUiBlockColumns.map(({ key, states }) => (
                <div key={key} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
                  {states.map(({ id, width, direction, props: { code, complete, directory, reply } }) => (
                    <div key={id} dir={direction} data-testid={id} style={{ width, display: "flex", flexDirection: "column" }}>
                      <ReplyUiBlock code={code} complete={complete} directory={directory} reply={reply} />
                    </div>
                  ))}
                </div>
              ))}
            </div>}
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
}
