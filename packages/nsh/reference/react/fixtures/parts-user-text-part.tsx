import { useLayoutEffect, useState } from "react";

import UserTextPart from "@/components/chat/message/parts/UserTextPart";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { userTextPartOf, userTextPartStates } from "../../../src/ui/parts-user-text-part.states";

const noop = () => {};

export function PartsUserTextPartFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ userMessageRenderingMode: "plain", collapsibleUserMessages: true });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {userTextPartStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} className="flex flex-col">
                <UserTextPart
                  part={userTextPartOf(state.id, state.text)}
                  isMobile={false}
                  agentMention={state.agentMention}
                  messageExpanded={state.expanded}
                  onExpandMessage={noop}
                  partIndex={0}
                  onTruncationChange={noop}
                  onCollapsedLinesChange={noop}
                  attachmentFilenames={[]}
                />
              </div>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
