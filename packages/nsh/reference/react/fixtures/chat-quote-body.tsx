import { ChatQuoteBody } from "@/components/chat/ChatQuoteBody";
import { I18nProvider } from "@/lib/i18n";

import { chatQuoteBodyStates } from "../../../src/ui/chat-quote-body.states";

export function ChatQuoteBodyFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {chatQuoteBodyStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id}>
              <ChatQuoteBody {...props} />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
