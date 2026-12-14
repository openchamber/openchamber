import { ProjectsSidebar } from "@/components/sections/projects/ProjectsSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { projectsSidebarProjects, projectsSidebarStates } from "../../../src/ui/projects-sidebar.states";
import { Tag, Tagger } from "./tag";

let prepared = false;
const ignore = () => undefined;

function prepare() {
  if (prepared) return;
  prepared = true;
  useProjectsStore.setState({ projects: [...projectsSidebarProjects] });
}

function tagParts(root: HTMLElement) {
  for (const { id } of projectsSidebarStates) {
    const sidebar = root.querySelector(`[data-testid="${id}"]`);
    if (!sidebar) continue;
    sidebar.querySelector("h2")?.parentElement?.setAttribute("data-testid", `${id}-header`);
    sidebar.querySelector("h2 + div > span")?.setAttribute("data-testid", `${id}-total`);
    sidebar.querySelector('button[aria-label]')?.setAttribute("data-testid", `${id}-add`);
  }
}

export function ProjectsSidebarFixture() {
  prepare();
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {projectsSidebarStates.map(({ id, width, height, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
              <Tag id={id}>
                <ProjectsSidebar onItemSelect={ignore} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
