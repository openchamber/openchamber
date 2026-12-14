import { Icon } from "@/components/icon/Icon";
import { ChatExternalLink } from "@/components/chat/message/parts/ChatExternalLink";
import { I18nProvider } from "@/lib/i18n";

import { CHAT_EXTERNAL_LINK_CLASSES, CHAT_EXTERNAL_LINK_ROW, chatExternalLinkStates } from "../../../src/ui/chat-external-link.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of chatExternalLinkStates) {
    root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", id);
  }
}

export function ChatExternalLinkFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, fontSize: 13, lineHeight: "19.5px" }}>
        {chatExternalLinkStates.map(({ id, width, direction, props }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", flexDirection: "column" }}>
            <ChatExternalLink
              href={props.href}
              title={props.title}
              aria-label={props.ariaLabel}
              className={props.row ? CHAT_EXTERNAL_LINK_ROW.react : CHAT_EXTERNAL_LINK_CLASSES.react}
            >
              {props.row ? (
                <>
                  <Icon name="search" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span data-testid={`${id}-text`} className="min-w-0 truncate">{props.text}</span>
                </>
              ) : (
                props.text
              )}
            </ChatExternalLink>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
