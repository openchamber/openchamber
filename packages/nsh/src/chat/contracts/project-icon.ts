import { computed, effect, signal, type Accessor } from "nsh";
import { Workspace } from "openchamber-native";
import { isChatDirectoryForHome } from "@/lib/chatDirectories";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { machineProjectOfSession, nodeMarkOf, useNodesStore } from "@/lib/locations/nodes-store";
import { matchSidebarHubProject } from "@/components/session/sidebar/list/machineProjects";
import { normalizePath } from "@/lib/pathNormalization";
import { PROJECT_ICON_MAP, resolveProjectColor } from "@/lib/projectMeta";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { spaceProjectDirectoryIn, useSpacesStore } from "@/lib/spaces/spaces-store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { select } from "../../state/bind";

export type SessionProjectMark =
  | { kind: "none" }
  | { kind: "chat" | "server" }
  | { kind: "project"; id: string; glyph: string; color?: string; image?: string; background?: string };

export function sessionProjectMark(
  directory: Accessor<string | null>,
  projectID: Accessor<string | null>,
  theme: Accessor<string>,
  foreground: Accessor<string>,
): Accessor<SessionProjectMark> {
  const projects = select(useProjectsStore, (state) => state.projects);
  const trees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const home = select(useDirectoryStore, (state) => state.homeDirectory);
  const space = select(useSpacesStore, (state) => spaceProjectDirectoryIn(state, directory()));
  const node = select(useNodesStore, (state) => nodeMarkOf(state.nodes, directory()));
  const active = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const archived = select(useGlobalSessionsStore, (state) => state.archivedSessions);
  const project = computed(() => {
    if (!directory() || isChatDirectoryForHome(directory(), home())) return null;
    const checkout = node() && machineProjectOfSession(node(), { directory: directory(), projectID: projectID() }, [...active(), ...archived()]);
    const anchor = space() ?? (checkout && matchSidebarHubProject(checkout, new Set(projects().flatMap((p) => normalizePath(p.path) ?? []))));
    return resolveProjectForSessionDirectory(projects(), trees(), directory(), anchor);
  });
  const image = signal<{ key: string; url: string } | null>(null);
  const key = computed(() => {
    const p = project();
    return p?.iconImage ? JSON.stringify([p.id, p.iconImage.updatedAt, theme(), foreground()]) : "";
  });
  effect(() => {
    const current = key();
    const p = project();
    if (!current || !p) return;
    let cancelled = false;
    void Workspace.projectImage(p.id, theme(), foreground()).then((url) => {
      if (!cancelled) image.set({ key: current, url });
    }).catch(() => { /* The project glyph remains visible. */ });
    return () => { cancelled = true; };
  });
  return computed(() => {
    if (isChatDirectoryForHome(directory(), home())) return { kind: "chat" };
    const p = project();
    if (!p) return { kind: nodeIdOfLocation(directory()) ? "server" : "none" };
    const cached = image();
    return { kind: "project", id: p.id, glyph: (p.icon && PROJECT_ICON_MAP[p.icon]) || "folder",
      color: resolveProjectColor(p.color) ?? undefined, background: p.iconBackground ?? undefined,
      image: cached?.key === key() ? cached?.url : undefined };
  });
}
