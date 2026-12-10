import { LongErrorText } from "@/components/chat/LongErrorText";
import { I18nProvider } from "@/lib/i18n";

import { longErrorTextStates } from "../../../src/ui/long-error-text.states";
import { Tagger } from "./tag";

function tagControls(root: HTMLElement) {
  for (const cell of root.querySelectorAll<HTMLElement>("[data-error-case]")) {
    const id = cell.dataset.errorCase;
    const toggle = cell.querySelector<HTMLButtonElement>("button[aria-controls]");
    toggle?.setAttribute("data-testid", `${id}-toggle`);
    if (toggle && (id === "chars-1001-expanded" || id === "scroll-cap") && !cell.dataset.referenceOpened) {
      cell.dataset.referenceOpened = "true";
      queueMicrotask(() => toggle.click());
    }
    cell.querySelector(".overlay-scrollbar-target")?.setAttribute("data-testid", `${id}-viewport`);
  }
}

export function LongErrorTextFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 396px)", alignItems: "start", gap: 12, padding: 16 }}>
        {longErrorTextStates.map(({ id, text }) => (
          <div key={id} data-error-case={id} className="chat-message-column"
            style={id === "scroll-cap" ? { gridArea: "2 / 3 / span 2" } : undefined}>
            <LongErrorText text={text} buttonClassName="ms-[0.875rem]">
              {(visibleText) => (
                <div data-testid={`${id}-text`} className="mt-1 ps-[1.375rem] typography-meta text-muted-foreground break-words">
                  {visibleText}
                </div>
              )}
            </LongErrorText>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
