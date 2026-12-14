import { MobileCleanState, MobileDiffDetail } from "@/apps/MobileDiffDetail";
import { I18nProvider } from "@/lib/i18n";

import { mobileDiffDetailStates } from "../../../src/ui/mobile-diff-detail.states";
import { Tagger } from "./tag";

const noop = () => {};

function tag(root: HTMLElement) {
  for (const state of mobileDiffDetailStates) {
    const unit = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!unit) continue;
    unit.setAttribute("data-testid", state.id);
    if (state.kind === "clean") continue;
    const header = unit.querySelector(":scope > header");
    header?.setAttribute("data-testid", `${state.id}-header`);
    const buttons = header ? [...header.querySelectorAll(":scope > button")] : [];
    buttons[0]?.setAttribute("data-testid", `${state.id}-back`);
    buttons[1]?.setAttribute("data-testid", `${state.id}-comment`);
    buttons[2]?.setAttribute("data-testid", `${state.id}-reviewed`);
    header?.querySelector("h2")?.setAttribute("data-testid", `${state.id}-file`);
    header?.querySelector("p")?.setAttribute("data-testid", `${state.id}-meta`);
    unit.lastElementChild?.setAttribute("data-testid", `${state.id}-body`);
    unit.querySelector(":scope > div:last-child button")?.setAttribute("data-testid", `${state.id}-retry`);
  }
}

export function MobileChangesStateFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileDiffDetailStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            {state.kind === "clean" ? (
              <MobileCleanState />
            ) : (
              <MobileDiffDetail
                path={state.path}
                previousPath={state.previousPath}
                subtitle={state.subtitle}
                diff={state.diff}
                fileExists={state.fileExists}
                unavailableReason={state.unavailableReason}
                error={state.error}
                onBack={noop}
                onRetry={noop}
                isReviewed={state.isReviewed}
                onToggleReviewed={state.reviewable ? noop : undefined}
              />
            )}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
