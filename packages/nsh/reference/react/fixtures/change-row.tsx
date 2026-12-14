import { useCallback } from "react";

import { ChangeRow } from "@/components/views/git/ChangeRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { changeRowStates } from "../../../src/ui/change-row.states";
import { Tag, Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id, props } of changeRowStates) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    if (!row) continue;
    const buttons = [...row.querySelectorAll("button")];
    const action = buttons.find((button) => button.textContent === props.actionSymbol);
    action?.setAttribute("data-testid", `${id}-action`);
    buttons.find((button) => button !== action)?.setAttribute("data-testid", `${id}-revert`);
    row.querySelector(":scope > span[aria-label]")?.setAttribute("data-testid", `${id}-status`);
    const diff = row.querySelector('[data-slot="diff-count"], .tabular-nums');
    diff?.setAttribute("data-testid", `${id}-stats`);
  }
}

function Rows() {
  const { t } = useI18n();
  const apply = useCallback(tagParts, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {changeRowStates.map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <Tag id={id}>
            <ChangeRow
              {...props}
              actionLabel={t(props.actionSymbol === "+" ? "gitView.changes.stageFileAria" : "gitView.changes.unstageFileAria", { path: props.file.path })}
              onAction={() => undefined}
              onViewDiff={() => undefined}
              onRevert={() => undefined}
            />
          </Tag>
        </div>
      ))}
      <Tagger apply={apply} />
    </div>
  );
}

export function ChangeRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Rows />
      </TooltipProvider>
    </I18nProvider>
  );
}
