import { UsageProviderCards } from "@/components/usage/UsageProviderCards";
import { I18nProvider } from "@/lib/i18n";
import { useQuotaStore } from "@/stores/useQuotaStore";

import { usageProviderCardsStates, usageProviderRowIds } from "../../../src/ui/usage-provider-cards.states";
import { Tagger } from "./tag";

useQuotaStore.setState({ resetDisplay: "absolute" });

export function UsageProviderCardsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {usageProviderCardsStates.map(({ id, width, direction, displayMode, groups }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <UsageProviderCards groups={groups} displayMode={displayMode} timeFormatPreference="auto" />
          </div>
        ))}
        <Tagger
          apply={(root) => {
            for (const state of usageProviderCardsStates) {
              const list = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
              if (!list) continue;
              list.setAttribute("data-testid", state.id);
              const cards = [...list.children];
              const ids = usageProviderRowIds(state);
              let next = 0;
              state.groups.forEach((group, index) => {
                const card = cards[index];
                card?.setAttribute("data-testid", ids[next] ?? "");
                next += 1;
                const rows = [...(card?.children[1]?.children ?? [])];
                group.rows.forEach((_, rowIndex) => {
                  rows[rowIndex]?.setAttribute("data-testid", ids[next] ?? "");
                  next += 1;
                });
              });
            }
          }}
        />
      </div>
    </I18nProvider>
  );
}
