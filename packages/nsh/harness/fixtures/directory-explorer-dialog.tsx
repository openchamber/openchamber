import { cleanup, host, platform, signal, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { DirectoryExplorerDialog } from "../../src/ui/directory-explorer-dialog";
import { setLocale } from "../../src/lib/i18n";
import {
  DIRECTORY_EXPLORER_HOME,
  DIRECTORY_EXPLORER_PROJECTS,
  directoryExplorerDialogState,
  directoryExplorerReads,
  explorerCandidate,
} from "../../src/ui/directory-explorer-dialog.states";
import { probe } from "../probe";

const formatPathForDisplay = (path: string, home: string) => {
  const trimmed = path.replace(/\/+$/, "") || "/";
  if (home && trimmed === home) return "~";
  return home && trimmed.startsWith(`${home}/`) ? `~/${trimmed.slice(home.length + 1)}` : trimmed;
};

export function DirectoryExplorerDialogFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const state = directoryExplorerDialogState(String(host.params.state ?? ""));
  const reads = directoryExplorerReads(state, (path) => probe(`list:${path}`)());
  const client = {
    list: opencodeClient.listLocalDirectory,
    paths: opencodeClient.getDirectoryRealPaths,
    home: opencodeClient.getFilesystemHome,
    create: opencodeClient.createDirectory,
  };
  const projects = useProjectsStore.getState();
  cleanup(() => {
    opencodeClient.listLocalDirectory = client.list;
    opencodeClient.getDirectoryRealPaths = client.paths;
    opencodeClient.getFilesystemHome = client.home;
    opencodeClient.createDirectory = client.create;
    useProjectsStore.setState(projects);
  });
  opencodeClient.listLocalDirectory = reads.list;
  opencodeClient.getDirectoryRealPaths = reads.realPaths;
  opencodeClient.getFilesystemHome = async () => DIRECTORY_EXPLORER_HOME;
  opencodeClient.createDirectory = async (path, options) => {
    probe(`create:${path}:${options?.asProject === true}`)();
    return { success: true, path };
  };
  useProjectsStore.setState({
    projects: DIRECTORY_EXPLORER_PROJECTS,
    addProject: async (path) => { probe(`add:${path}`)(); return { id: "added-project", path }; },
    addProjects: async (paths) => { probe(`add-many:${paths.join(",")}`)(); return paths.map((path, index) => ({ id: `added-project-${index}`, path })); },
  });
  if (state.direction === "rtl") void setLocale("ar");
  const open = signal(state.open);

  return (
    <View testID="fixture" class="bg-background" style={{ width: state.width, height: state.height, direction: state.direction }}>
      <DirectoryExplorerDialog
        testID={state.id}
        open={open()}
        onOpenChange={(next) => {
          probe(`openChange:${next}`)();
          open.set(next);
        }}
        homeDirectory={DIRECTORY_EXPLORER_HOME}
        isMobile={state.surface === "mobile"}
        vscodeRuntime={state.surface === "vscode"}
        openCodeProjects={state.listing === "opencode" ? [explorerCandidate] : []}
        onProjectAdded={state.single ? (project) => probe(`added:${project.id}:${project.path}`)() : undefined}
        formatPathForDisplay={formatPathForDisplay}
        formatDirectoryName={(path) => path.replace(/\/+$/, "").split("/").pop() ?? path}
      />
    </View>
  );
}
