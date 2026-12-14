import { SavedWorkflowPage } from "@/components/chat/workflows/SavedWorkflowPage";
import { I18nProvider } from "@/lib/i18n";

import { SAVED_WORKFLOW_DIRECTORY, SAVED_WORKFLOW_OWNER_TITLE, savedWorkflowPageStates } from "../../../src/ui/saved-workflow-page.states";
import { Tag, Tagger } from "./tag";

const noop = () => undefined;

const tagParts = (root: HTMLElement) => {
  for (const { id } of savedWorkflowPageStates) {
    const page = root.querySelector(`[data-testid="${id}"]`);
    if (!page) continue;
    const sections = Array.from(page.querySelectorAll("section"));
    sections[0]?.setAttribute("data-testid", `${id}-triggers`);
    sections[1]?.setAttribute("data-testid", `${id}-runs`);
    sections[2]?.setAttribute("data-testid", `${id}-script`);
    const runs = sections[1];
    if (runs) {
      const [all, failed] = Array.from(runs.querySelectorAll('[role="group"] button'));
      all?.setAttribute("data-testid", `${id}-runs-filter-all`);
      failed?.setAttribute("data-testid", `${id}-runs-filter-failed`);
      Array.from(runs.children).filter((child) => child.matches("button.h-7")).forEach((row, index) => row.setAttribute("data-testid", `${id}-runs-run-${index}`));
    }
  }
};

export function SavedWorkflowPageFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {savedWorkflowPageStates.map(({ id, width, height, direction, wide, workflow, runs }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
            <Tag id={id}>
              <SavedWorkflowPage
                workflow={workflow}
                directory={SAVED_WORKFLOW_DIRECTORY}
                runs={runs}
                titles={() => ({ deleted: false, title: SAVED_WORKFLOW_OWNER_TITLE })}
                wide={wide}
                lead={null}
                onRun={noop}
                onEdit={noop}
                onSelectRun={noop}
              />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
