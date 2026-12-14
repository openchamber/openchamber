import UserContextPart from "@/components/chat/message/parts/UserContextPart";
import { I18nProvider } from "@/lib/i18n";

import { partsUserContextPartStates } from "../../../src/ui/parts-user-context-part.states";
import { Tagger } from "./tag";

const noop = () => {};

function tag(root: HTMLElement) {
  for (const { id } of partsUserContextPartStates) {
    const card = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!card) continue;
    card.setAttribute("data-testid", id);
    const quote = card.children[0];
    quote?.setAttribute("data-testid", `${id}-quote`);
    card.children[1]?.setAttribute("data-testid", `${id}-comment`);
    const caption = quote?.querySelector(":scope > div.flex");
    caption?.setAttribute("data-testid", `${id}-caption`);
    quote?.querySelector(":scope > div.whitespace-pre-wrap")?.setAttribute("data-testid", `${id}-body`);
  }
}

export function PartsUserContextPartFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {partsUserContextPartStates.map(({ id, width, direction, payload, collapsed }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <UserContextPart payload={payload} collapsed={collapsed} onExpand={noop} attachmentFilenames={[]} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
