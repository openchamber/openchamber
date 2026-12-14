import { host, signal, View } from "nsh";

import { ProjectActionEditorDialog } from "../../src/ui/project-action-editor-dialog";
import type { ProjectActionEditorTarget } from "../../src/ui/project-action-editor-dialog";
import {
  PROJECT_ACTION_EDITOR_ID,
  projectActionEditorSshInstances,
  projectActionEditorState,
} from "../../src/ui/project-action-editor-dialog.states";
import { probe } from "../probe";

export function ProjectActionEditorDialogFixture() {
  const state = projectActionEditorState(String(host.params.state ?? ""));
  const target = signal<ProjectActionEditorTarget | null>(state.target);
  const result = host.params.result !== "fail";
  return (
    <View testID="fixture" class="flex-1 w-full bg-background" style={{ direction: state.direction }}>
      <ProjectActionEditorDialog
        testID={PROJECT_ACTION_EDITOR_ID}
        target={target()}
        canShare={state.canShare}
        isMobile={state.nshOnly?.isMobile}
        isDesktopShellApp={state.nshOnly?.isDesktopShellApp}
        desktopSshInstances={projectActionEditorSshInstances}
        onLoadDesktopSsh={async () => probe("loadDesktopSsh")()}
        onOpenChange={(open) => {
          probe(`open:${open}`)();
          if (!open) target.set(null);
        }}
        onSave={async (action, to) => {
          probe(`save:${to}:${action.name}|${action.command}|${action.icon ?? ""}|${action.runIn ?? ""}|${(action.platforms ?? []).join(",")}|${action.openUrl ?? ""}|${action.desktopOpenSshForward ?? ""}`)();
          return result;
        }}
        onDelete={async () => {
          probe("delete")();
          return result;
        }}
      />
    </View>
  );
}
