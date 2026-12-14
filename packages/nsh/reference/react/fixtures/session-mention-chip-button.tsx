import { SessionMentionChipButton } from "@/components/chat/message/parts/SessionMentionChipButton";
import { I18nProvider } from "@/lib/i18n";

import { sessionMentionChipButtonStates } from "../../../src/ui/session-mention-chip-button.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of sessionMentionChipButtonStates) {
    const button = root.querySelector(`[data-testid="${id}-frame"] button`);
    button?.setAttribute("data-testid", id);
    button?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    button?.querySelector("span")?.setAttribute("data-testid", `${id}-label`);
  }
}

export function SessionMentionChipButtonFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, fontSize: 14, lineHeight: "21px" }}>
        {sessionMentionChipButtonStates.map(({ id, width, direction, chip, target }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", alignItems: "flex-start" }}>
            <SessionMentionChipButton chip={chip} target={target} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
