import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { MobileTreeGeometry } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { useCollapsedSessionActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";
import { useRunWork } from "@/components/session/sidebar/sessions/useRunWork";
import { useZoneProjectNames } from "@/components/session/sidebar/sessions/useZoneProjectNames";
import { useSessionDraftRow } from "@/components/session/sidebar/works/useSessionDraftRow";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useGitBranchLabel } from "@/stores/useGitStore";

import { select, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { MobileDraftRow, MobileRunRow } from "./mobile-work-rows";
import { RunSidebarRow } from "./run-sidebar-row";
import type { RunSidebarRowProps } from "./run-sidebar-row";

type RunRow = Extract<SessionSidebarRow, { kind: "run" }>;
type DraftRow = Extract<SessionSidebarRow, { kind: "draft" }>;

const NO_NAVIGATION = () => undefined;
const revealed = (key: string) => track(useMobileSidebarRowsStore).revealedKey === key;
const setRevealed = (key: string, next: boolean) => useMobileSidebarRowsStore.getState().setRevealed(key, next);

const projectOf = (projectId: () => string | null) => {
  const projects = select(useProjectsStore, (state) => state.projects);
  return () => {
    const id = projectId();
    return id ? projects().find((project) => project.id === id) ?? null : null;
  };
};

export function RunSidebarRowHost(props: Omit<RunSidebarRowProps, "work" | "project" | "activityState">) {
  const work = useHook(() => useRunWork(props.run, props.laneNodes, NO_NAVIGATION));
  const activity = useHook(() => useCollapsedSessionActivityState({ nodes: props.laneNodes, blockingSessionIds: props.blockingSessionIds }));
  const project = projectOf(() => props.detailed && props.mixed ? props.projectId : null);
  return <RunSidebarRow {...props} work={work()} activityState={activity()} project={project()} />;
}

export function MobileRunRowHost(props: { row: RunRow; geometry: MobileTreeGeometry; toggleParent: (key: string) => void; onNavigate: () => void; testID?: string }) {
  const work = useHook(() => useRunWork(props.row.run, props.row.laneNodes, () => props.onNavigate()));
  const activity = useHook(() => useCollapsedSessionActivityState({ nodes: props.row.laneNodes, blockingSessionIds: props.row.blockingSessionIds }));
  const projectNamed = useHook(() => useZoneProjectNames());
  const project = projectOf(() => props.row.detailed && props.row.renderContext === "timeline-mixed" ? props.row.projectId : null);
  return (
    <MobileRunRow testID={props.testID} row={props.row} geometry={props.geometry} toggleParent={props.toggleParent}
      work={work()} activityState={activity()} mixedProject={project()} showProjectName={projectNamed()}
      revealed={revealed(props.row.key)} renaming={track(useMobileSidebarRowsStore).renamingKey === props.row.key} onRevealedChange={setRevealed}
      onStartRename={(key) => useMobileSidebarRowsStore.getState().startRename(key)}
      onStopRename={() => useMobileSidebarRowsStore.getState().stopRename()}
    />
  );
}

export function MobileDraftRowHost(props: { row: DraftRow; geometry: MobileTreeGeometry; onNavigate: () => void; testID?: string }) {
  const work = useHook(() => useSessionDraftRow(props.row.draft, () => props.onNavigate()));
  const projectNamed = useHook(() => useZoneProjectNames());
  const branch = useHook(() => useGitBranchLabel(props.row.detailed ? props.row.draft.directory : null));
  const project = projectOf(() => props.row.detailed && props.row.mixed ? props.row.draft.projectId ?? null : null);
  return (
    <MobileDraftRow testID={props.testID} row={props.row} geometry={props.geometry} work={work()} branch={branch()} mixedProject={project()}
      showProjectName={projectNamed()} revealed={revealed(props.row.key)} onRevealedChange={setRevealed} />
  );
}
