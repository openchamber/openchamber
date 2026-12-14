import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { AssistantCopyButton } from "@/components/chat/message/body/AssistantCopyButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { assistantCopyButtonIds, assistantCopyButtonStates } from "../../../src/ui/assistant-copy-button.states";
import { Tagger } from "./tag";

type CopyPhase = "ready" | "no-text" | "unmounted";

export function AssistantCopyButtonFixture() {
  const requestedState = new URLSearchParams(location.search).get("state");
  const state = assistantCopyButtonStates.find(({ id }) => id === requestedState) ?? assistantCopyButtonStates[0];
  const ids = assistantCopyButtonIds(state.id);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<CopyPhase>("ready");
  const [copyCount, setCopyCount] = useState(0);

  useLayoutEffect(() => {
    if (!frame) return;
    const readPhase = () => {
      const next = frame.dataset.copyPhase;
      if (next === "ready" || next === "no-text" || next === "unmounted") {
        setPhase(next);
      }
    };
    const observer = new MutationObserver(readPhase);
    observer.observe(frame, { attributes: true, attributeFilter: ["data-copy-phase"] });
    readPhase();
    return () => observer.disconnect();
  }, [frame]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={(root) => {
          const button = frame?.querySelector("button");
          button?.setAttribute("data-testid", ids.button);
          button?.querySelector("svg")?.setAttribute("data-testid", ids.icon);
          root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", ids.tooltip);
        }} />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div
              ref={setFrame}
              data-assistant-copy-state={state.id}
              data-copy-phase="ready"
              data-copy-count={copyCount}
              style={{ display: "grid", placeItems: "center", width: 192, height: 112 }}
            >
              {phase !== "unmounted" && (
                <AssistantCopyButton
                  hasCopyableText={phase !== "no-text" && state.hasCopyableText !== false}
                  isTouchContext={state.isTouchContext ?? false}
                  onCopyMessage={() => {
                    setCopyCount((count) => count + 1);
                    return Promise.resolve(state.copyResult ?? true);
                  }}
                />
              )}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
