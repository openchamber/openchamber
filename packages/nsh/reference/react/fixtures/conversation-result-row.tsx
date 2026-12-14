import { ConversationResultRow } from "@/components/search/ConversationResultRow";
import type { ConversationResultContext } from "@/components/search/conversationResultContext";
import { I18nProvider } from "@/lib/i18n";

import { conversationResultRowStates } from "../../../src/ui/conversation-result-row.states";
import type { ConversationResultRowMetaItem } from "../../../src/ui/conversation-result-row.states";
import { Tagger } from "./tag";

const contextOf = (items: readonly ConversationResultRowMetaItem[] | undefined): ConversationResultContext | undefined => (
  items
    ? { project: null, folderLabel: null, branchLabel: null, worktreeFolder: null, spaceLabel: null, extras: items }
    : undefined
);

const tagRows = (root: HTMLElement) => {
  for (const { id, contextItems } of conversationResultRowStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
    const row = frame?.querySelector<HTMLElement>("[data-conversation-result]");
    if (!frame || !row) continue;
    const tag = (selector: string, testID: string) => row.querySelector(selector)?.setAttribute("data-testid", testID);
    row.setAttribute("data-testid", id);
    tag("[data-conversation-title-action]", `${id}-title-action`);
    tag("[data-conversation-title]", `${id}-title`);
    tag("[data-conversation-age]", `${id}-age`);
    tag("[data-search-meta]", `${id}-meta`);
    tag("[data-conversation-excerpt-action]", `${id}-excerpt-action`);
    tag("[data-conversation-more-matches]", `${id}-more-matches`);
    const keys = (contextItems ?? []).map((item) => item.key);
    for (const key of keys) tag(`[data-search-meta-item="${key}"]`, `${id}-meta-${key}`);
    row.querySelectorAll("[data-search-meta-divider]").forEach((divider) => {
      const key = divider.nextElementSibling?.getAttribute("data-search-meta-item");
      const index = key ? keys.indexOf(key) : -1;
      if (index > 0) divider.setAttribute("data-testid", `${id}-meta-divider-${index}`);
    });
  }
};

export function ConversationResultRowFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {conversationResultRowStates.map(({ id, width, direction, result, contextItems, showMoreMatches, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ConversationResultRow
              {...props}
              result={result}
              context={contextOf(contextItems)}
              onOpen={() => undefined}
              onOpenExcerpt={() => undefined}
              onShowMoreMatches={showMoreMatches ? () => undefined : undefined}
            />
          </div>
        ))}
        <Tagger apply={tagRows} />
      </div>
    </I18nProvider>
  );
}
