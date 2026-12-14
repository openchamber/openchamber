import { cleanup, host, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../src/lib/i18n";
import { SpacesView } from "../../src/ui/spaces-view";
import { currentSpaces, spacesProject, spacesViewState, staleReadFailure } from "../../src/ui/spaces-view.states";

export function SpacesViewFixture() {
  const state = spacesViewState(String(host.params.state ?? ""));
  const { projects } = useProjectsStore.getState();
  const { spacesPageProjectId } = useUIStore.getState();
  useProjectsStore.setState({ projects: state.hasProject ? [spacesProject] : [] });
  useUIStore.setState({ spacesPageProjectId: spacesProject.id });
  cleanup(() => { useProjectsStore.setState({ projects }); useUIStore.setState({ spacesPageProjectId }); });
  const journey = state.mode === "list" || state.mode === "stale" ? new Map(currentSpaces.map((entry) => [entry.id, entry])) : state.mode === "empty" ? new Map() : null;
  const reason = state.mode === "failed" || state.mode === "stale" ? t("spaces.failure.unexpected", { message: staleReadFailure }) : state.mode === "known-error" ? t("spaces.failure.dockerMissing") : null;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View testID={`${state.id}-frame`} class="relative h-[440px]" style={{ width: state.width }}>
        <SpacesView testID={state.id} journey={journey} errorReason={reason} />
      </View>
    </View>
  );
}
