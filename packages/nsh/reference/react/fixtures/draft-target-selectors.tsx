import { DraftTargetSelectors } from "@/components/chat/composer/ui/DraftTargetSelectors";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";

import { draftTargetProjects, draftTargetSelectorsStates } from "../../../src/ui/draft-target-selectors.states";
import { Tag } from "./tag";

const noop = () => {};

export function DraftTargetSelectorsFixture() {
  const theme = getDefaultTheme(false);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {draftTargetSelectorsStates.map((state) => {
            const selected = draftTargetProjects.find((project) => project.id === state.selectedProjectId) ?? draftTargetProjects[0];
            return (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <Tag id={state.id}>
                  <DraftTargetSelectors
                    projects={draftTargetProjects}
                    selectedProject={selected}
                    selectedDirectory={null}
                    selectedBranchLabel={null}
                    selectedBranchIsKnown={false}
                    hasUncommittedChanges={false}
                    projectRootBranchOption={null}
                    worktreeBranchOptions={[]}
                    spaceBranchOptions={[]}
                    machineBranchOptions={[]}
                    branchItems={[]}
                    showBranchSelector={false}
                    onProjectChange={noop}
                    onDirectoryChange={noop}
                    theme={theme}
                  />
                </Tag>
              </div>
            );
          })}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
