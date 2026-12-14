import { GlobalQuestionDialogs } from "@/components/layout/GlobalQuestionDialogs";
import { I18nProvider } from "@/lib/i18n";

import { globalQuestionDialogsStates } from "../../../src/ui/global-question-dialogs.states";

export function GlobalQuestionDialogsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {globalQuestionDialogsStates.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <GlobalQuestionDialogs />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
