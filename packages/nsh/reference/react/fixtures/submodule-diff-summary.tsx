import { SubmoduleDiffSummary } from "@/components/views/SubmoduleDiffSummary";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { submoduleDiffSummaryStates } from "../../../src/ui/submodule-diff-summary.states";
import { Tagger } from "./tag";

function SubmoduleDiffSummaryTags() {
  const { t } = useI18n();
  const trackedLabel = t("diffView.submodule.trackedChanges");
  const untrackedLabel = t("diffView.submodule.untrackedFiles");

  return (
    <Tagger apply={(root) => {
      root.querySelectorAll<HTMLElement>("[data-state-id]").forEach((cell) => {
        const id = cell.dataset.stateId;
        const summary = cell.firstElementChild;
        if (!id || !summary) return;

        summary.setAttribute("data-testid", id);
        const [title, ...rows] = Array.from(summary.children);
        title?.setAttribute("data-testid", `${id}-title`);
        for (const row of rows) {
          let name = "commit";
          if (row.textContent === trackedLabel) name = "tracked";
          if (row.textContent === untrackedLabel) name = "untracked";
          row.setAttribute("data-testid", `${id}-${name}`);
        }
      });
    }} />
  );
}

export function SubmoduleDiffSummaryFixture() {
  return (
    <I18nProvider>
      <SubmoduleDiffSummaryTags />
      {submoduleDiffSummaryStates.map(({ id, staged, state }) => (
        <div key={id} data-state-id={id}>
          <SubmoduleDiffSummary state={state} staged={staged} />
        </div>
      ))}
    </I18nProvider>
  );
}
