import { useLayoutEffect, useState } from "react";

import { SessionReviewHintRow } from "@/components/chat/SessionReviewHintRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";
import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { sessionReviewHintRowLocale, sessionReviewHintRowStates } from "../../../src/ui/session-review-hint-row.states";

const actionTooltips = [
  ["ai-review", "contextTooltips.chat.aiReview"],
  ["walkthrough", "contextTooltips.chat.walkthrough"],
] as const;

function tagFixture() {
  const root = document.getElementById("fixture");
  if (!root) return;
  const tag = () => {
    const popups = [...document.querySelectorAll('[data-slot="tooltip-content"][data-open]')];
    for (const { id } of sessionReviewHintRowStates) {
      const row = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      if (!row) continue;
      row.setAttribute("data-testid", id);
      row.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
      row.querySelector("span")?.setAttribute("data-testid", `${id}-text`);
      const buttons = row.querySelectorAll("button");
      for (const [index, [part, tooltipKey]] of actionTooltips.entries()) {
        const button = buttons[index];
        button?.setAttribute("data-testid", `${id}-${part}`);
        if (!button?.hasAttribute("data-popup-open")) continue;
        popups.find((element) => element.textContent === dict[tooltipKey])
          ?.setAttribute("data-testid", `${id}-${part}-tooltip`);
      }
    }
  };
  const observer = new MutationObserver(tag);
  observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-popup-open", "data-open"] });
  tag();
  return () => observer.disconnect();
}

export function SessionReviewHintRowFixture() {
  const [sync] = useState(() => {
    const params = new URLSearchParams(location.search);
    useI18nStore.setState({ locale: sessionReviewHintRowLocale, dictionary: dict });
    useUIStore.setState({
      sessionReviewOfferEnabled: params.get("reviewOfferEnabled") !== "false",
      sessionDoneHintEnabled: params.get("doneHintEnabled") !== "false",
    });
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    for (const { props: { directory, sessionId, session, status } } of sessionReviewHintRowStates) {
      if (!directory) continue;
      childStores.ensureChild(directory, { bootstrap: false }).setState({
        session: session ? [session] : [],
        session_status: sessionId && status ? { [sessionId]: status } : {},
      });
    }
    const runtimeKey = "reference:session-review-hint-row";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "/review-hint-fixture", subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(tagFixture, []);
  useLayoutEffect(() => () => {
    sync.messageLoader.dispose();
    sync.childStores.disposeAll();
  }, [sync]);

  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <TooltipProvider>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "64px 16px 16px" }}>
            {sessionReviewHintRowStates.map(({ id, width, direction, props: { sessionId, directory } }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <SessionReviewHintRow sessionId={sessionId} directory={directory} onAIReview={() => undefined} />
              </div>
            ))}
          </div>
        </TooltipProvider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
