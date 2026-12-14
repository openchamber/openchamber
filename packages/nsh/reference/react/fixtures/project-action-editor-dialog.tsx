import { useLayoutEffect } from "react";

import { ProjectActionEditorDialog } from "@/components/sections/projects/ProjectActionEditorDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { PROJECT_ACTION_ICONS } from "@/lib/projectActions";

import { PROJECT_ACTION_EDITOR_ID, projectActionEditorState } from "../../../src/ui/project-action-editor-dialog.states";
import { Tagger } from "./tag";

const ID = PROJECT_ACTION_EDITOR_ID;

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagDialog = (root: HTMLElement) => {
  const popup = root.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!popup) return;
  tag(popup, ID);
  tag(popup.querySelector('[data-slot="dialog-title"]'), `${ID}-title`);
  tag(popup.querySelector('[data-slot="dialog-footer"]'), `${ID}-footer`);
  tag(popup.querySelector('[data-slot="dialog-header"]')?.nextElementSibling, `${ID}-body`);
  const inputs = popup.querySelectorAll<HTMLElement>("input");
  tag(inputs[0], `${ID}-name`);
  tag(popup.querySelector("textarea"), `${ID}-command`);
  tag(inputs[inputs.length - 1], `${ID}-url`);
  tag(popup.querySelector('[data-slot="dropdown-menu-trigger"]'), `${ID}-icon`);
  const groups = popup.querySelectorAll<HTMLElement>('[role="group"]');
  tag(groups[0], `${ID}-source`);
  tag(groups[1], `${ID}-run-in`);
  tag(groups[2], `${ID}-platforms`);
  groups[2]?.querySelectorAll("button").forEach((button, index) => {
    tag(button, index === 0 ? `${ID}-platform-all` : `${ID}-platform-${["macos", "linux", "windows"][index - 1]}`);
  });
  const buttons = [...popup.querySelectorAll<HTMLElement>('[data-slot="dialog-footer"] button')];
  const [first, ...rest] = buttons;
  if (buttons.length === 3) {
    tag(first, `${ID}-delete`);
    tag(rest[0], `${ID}-cancel`);
    tag(rest[1], `${ID}-save`);
  } else {
    tag(first, `${ID}-cancel`);
    tag(rest[0], `${ID}-save`);
  }
  const helpers = [...popup.querySelectorAll<HTMLElement>("p")];
  tag(popup.querySelector("p span.block"), `${ID}-source-hint`);
  tag(helpers[helpers.length - 1], `${ID}-url-variables`);
  const menu = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
  menu?.querySelectorAll<HTMLElement>("button[aria-pressed]").forEach((button, index) => tag(button, `${ID}-icon-${PROJECT_ACTION_ICONS[index]?.key ?? index}`));
};

export function ProjectActionEditorDialogFixture() {
  const state = projectActionEditorState(new URLSearchParams(location.search).get("state"));
  const container = document.getElementById("fixture");
  useLayoutEffect(() => {
    if (!container) return;
    Object.assign(container.style, { display: "block", position: "fixed", inset: "0" });
    container.dir = state.direction;
    return () => container.removeAttribute("style");
  }, [container, state.direction]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <OverlayContainerContext.Provider value={container}>
          <Tagger apply={tagDialog} />
          <ProjectActionEditorDialog
            target={state.target}
            canShare={state.canShare}
            onOpenChange={() => undefined}
            onSave={async () => false}
            onDelete={async () => false}
          />
        </OverlayContainerContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
