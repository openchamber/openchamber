import { formatDiffTotals } from "@/components/views/diffView/diffTotals";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { diffDataStates } from "../../../src/ui/diff-data.states";

function DiffDataStates() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {diffDataStates.map(({ id, width, direction, caption, args }) => (
        <div key={id} data-testid={`${id}-frame`} dir={direction ?? "ltr"} style={{ width }}>
          {caption ? <div data-testid={`${id}-caption`} className="text-start text-xs">{t(caption)}</div> : null}
          <div data-testid={id} className="flex items-center">{formatDiffTotals(...args)}</div>
        </div>
      ))}
    </div>
  );
}

export function DiffDataFixture() {
  return (
    <I18nProvider>
      <DiffDataStates />
    </I18nProvider>
  );
}
