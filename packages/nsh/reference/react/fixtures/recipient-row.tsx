import { RecipientRow } from "@/components/chat/sharePages/RecipientRow";
import { I18nProvider } from "@/lib/i18n";

import { recipientRowStates } from "../../../src/ui/recipient-row.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

const tagRows = (root: HTMLElement) => {
  for (const state of recipientRowStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"] li`);
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
    const line = row.firstElementChild;
    tag(line?.querySelector(":scope > span:first-child > span:first-child"), "label");
    tag(line?.querySelector(":scope > span.flex-1"), "status");
    tag(line?.querySelector("button[aria-label]"), "actions");
    tag(row.querySelector(":scope > p.line-clamp-4"), "summary");
    tag(row.querySelector(":scope > p:not(.line-clamp-4)"), "error");
    const copies = row.querySelectorAll(":scope > div.flex-wrap > button");
    tag(copies[0], "copy-link");
    tag(copies[1], "copy-pin");
  }
};

const MENU_ITEMS: ReadonlyArray<[string, string]> = [
  ["Make a new link", "resend"],
  ["Send again", "resend"],
  ["Stop waiting", "dismiss"],
  ["Cancel link", "cancel"],
  ["Withdraw page", "cancel"],
];

const tagMenu = (root: HTMLElement) => {
  const trigger = root.querySelector('button[aria-expanded="true"][aria-label]');
  const owner = trigger?.closest("li")?.getAttribute("data-testid");
  if (!owner) return;
  for (const item of document.querySelectorAll('[role="menuitem"]')) {
    const match = MENU_ITEMS.find(([text]) => item.textContent?.trim() === text);
    if (match) item.setAttribute("data-testid", `${owner}-${match[1]}`);
  }
};

const tagAll = (root: HTMLElement) => {
  tagRows(root);
  tagMenu(root);
};

export function RecipientRowFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagAll} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {recipientRowStates.map(({ id, width, direction, recipient, documentReady, dismissable }) => (
          <ul key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, margin: 0, padding: 0, listStyle: "none" }}>
            <RecipientRow
              sessionId="ses_share"
              callId="call_share"
              recipient={recipient}
              documentReady={documentReady}
              dismissable={dismissable}
              onGroup={noop}
              reload={noop}
              onTurnedOff={noop}
            />
          </ul>
        ))}
      </div>
    </I18nProvider>
  );
}
