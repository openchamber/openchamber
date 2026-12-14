import { effect, host, platform, signal, View } from "nsh";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { setLocale } from "../../src/lib/i18n";
import { MoveSessionDialog } from "../../src/ui/move-session-dialog";
import { MOVE_SOURCE, moveDialogCase, moveDialogSession, moveSessionDialogStates } from "../../src/ui/move-session-dialog.states";
import { probe } from "../probe";

function fixture(caseId: string) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = moveDialogCase(caseId);
  if (state.rtl) void setLocale("ar");
  const open = signal(state.open);
  const printed = signal(false);
  const root = moveDialogSession("root", MOVE_SOURCE, "external");
  const child = moveDialogSession("child", MOVE_SOURCE, "root");
  const external = moveDialogSession("external", "/other");
  useGlobalSessionsStore.setState({ entityById: new Map([[root.id, root], [child.id, child], [external.id, external]]) });
  effect(() => {
    if (open() || printed()) return;
    printed.set(true);
    probe("closed")();
  });

  return (
    <View testID="fixture" class="flex-1 w-full" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <MoveSessionDialog
        open={open()}
        onOpenChange={(next) => open.set(next)}
        sourceDirectory={`${MOVE_SOURCE}/`}
        sessionId={host.params.missing === "true" ? "missing" : "child"}
        projectsInSidebarOrder={state.projects}
        isVSCode={state.isVSCode}
        defaultChoosingFolder={state.choosing}
        requestSessionTreeMove={({ root: selected, sourceDirectory, projectDirectory }) => {
          probe(`move:${selected.id}:${sourceDirectory}:${projectDirectory}`)();
        }}
        testID={state.id}
      />
    </View>
  );
}

export function MoveSessionDialogFixture() {
  return fixture(String(host.params.case ?? ""));
}

export const moveSessionDialogVariants = moveSessionDialogStates.slice(1).map(({ id }) => (
  [`move-session-dialog-${id}`, () => fixture(id)] as const
));
