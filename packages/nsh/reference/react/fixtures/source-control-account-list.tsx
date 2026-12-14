import { SourceControlAccountList } from "@/components/sections/openchamber/SourceControlAccountList";
import { Button } from "@/components/ui/button";
import { I18nProvider } from "@/lib/i18n";

import { sourceControlAccountLabels as labels, sourceControlAccountListStates } from "../../../src/ui/source-control-account-list.states";
import { Tagger } from "./tag";

function tagParts(fixture: HTMLElement) {
  for (const state of sourceControlAccountListStates) {
    const root = fixture.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    root.setAttribute("data-testid", state.id);
    Array.from(root.children).forEach((group, groupIndex) => {
      const groupID = `${state.id}-group-${groupIndex}`;
      group.setAttribute("data-testid", groupID);
      const [header, accounts] = Array.from(group.children);
      const [avatar, names] = Array.from(header?.children ?? []);
      avatar?.setAttribute("data-testid", `${groupID}-avatar`);
      names?.children[0]?.setAttribute("data-testid", `${groupID}-name`);
      names?.children[1]?.setAttribute("data-testid", `${groupID}-username`);
      Array.from(accounts?.children ?? []).forEach((row, accountIndex) => {
        const rowID = `${groupID}-account-${accountIndex}`;
        row.setAttribute("data-testid", rowID);
        const spans = Array.from(row.firstElementChild?.children ?? []);
        spans[0]?.setAttribute("data-testid", `${rowID}-source`);
        for (const span of spans.slice(1)) {
          if (span.classList.contains("rounded-full")) span.setAttribute("data-testid", `${rowID}-current`);
          else if (span.classList.contains("font-mono")) span.setAttribute("data-testid", `${rowID}-handle`);
          else if (!span.hasAttribute("aria-hidden")) span.setAttribute("data-testid", `${rowID}-status`);
        }
      });
    });
  }
}

export function SourceControlAccountListFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sourceControlAccountListStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <SourceControlAccountList
              accounts={state.accounts}
              avatarAlt={(username) => `${username} avatar`}
              sourceLabel={(account) => labels.sources[account.source]}
              statusLabel={(account) => (account.status === "invalid" ? labels.invalid : null)}
              currentLabel={labels.current}
              renderActions={(account) => (
                <Button data-testid={`${state.id}-action-${account.id}`} variant="outline" size="xs">
                  {labels.action}
                </Button>
              )}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
