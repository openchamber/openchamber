import { signal, Text, View, windowSize } from "nsh";

import { normalizePath } from "@/lib/pathNormalization";
import type { Session } from "@/lib/opencode/model";
import { formatDirectoryName, formatPathForDisplay } from "@/lib/utils";
import { buildSessionTreeMoveMessages, requestSessionTreeMove } from "@/lib/worktrees/sessionWorktreeMove";
import { collectSessionMoveDescendants } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { ProjectPicker } from "../app/projects/lazy-dialogs";
import { t } from "../lib/i18n";
import { translateUi } from "../lib/i18n/ui-translate";
import { useProjectsInSidebarOrder } from "../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";

type MoveProject = {
  id: string;
  path: string;
  displayName: string;
  displayPath: string;
};

export type MoveSessionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  sourceDirectory: string;
  projectsInSidebarOrder?: readonly MoveProject[];
  isVSCode?: boolean;
  defaultChoosingFolder?: boolean;
  requestSessionTreeMove?: (move: { root: Session; sourceDirectory: string; projectDirectory: string }) => void;
  testID?: string;
};

const ROW_CLASS = "min-w-0 flex-row items-center gap-2 rounded-md px-2 py-1.5 hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:pointer-events-none";
const LABEL_CLASS = "min-w-0 flex-1 truncate text-[13.5px] leading-[20px] text-foreground";

const moveTree = ({ root, sourceDirectory, projectDirectory }: { root: Session; sourceDirectory: string; projectDirectory: string }) => {
  requestSessionTreeMove({
    kind: "project",
    root,
    descendants: collectSessionMoveDescendants(root, []),
    sourceDirectory,
    projectDirectory,
    messages: buildSessionTreeMoveMessages(translateUi, { success: "sessions.moveSession.success", failure: "sessions.moveSession.failed" }),
  });
};

export function MoveSessionDialog(props: MoveSessionDialogProps) {
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const homeDirectory = select(useDirectoryStore, (state) => state.homeDirectory);
  const ordered = useHook(() => useProjectsInSidebarOrder(storedProjects(), props.open));
  const projects = (): readonly MoveProject[] => props.projectsInSidebarOrder ?? ordered().map((project) => ({
    id: project.id,
    path: project.path,
    displayName: project.label?.trim() || formatDirectoryName(project.path),
    displayPath: formatPathForDisplay(project.path, homeDirectory()),
  }));
  const choosingFolder = signal(props.defaultChoosingFolder ?? false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const moveTo = (directory: string) => {
    const { sessionId, sourceDirectory } = props;
    props.onOpenChange(false);
    const { entityById } = useGlobalSessionsStore.getState();
    let root = entityById.get(sessionId);
    if (!root) return;
    const visited = new Set([root.id]);
    for (
      let parent = entityById.get(root.parentID ?? "");
      parent && parent.directory === root.directory && !visited.has(parent.id);
      parent = entityById.get(root.parentID ?? "")
    ) {
      visited.add(parent.id);
      root = parent;
    }
    (props.requestSessionTreeMove ?? moveTree)({ root, sourceDirectory, projectDirectory: directory });
  };

  return (
    <>
      <Dialog open={props.open && !choosingFolder()} onOpenChange={props.onOpenChange}>
        <DialogContent testID={props.testID} class="max-w-md">
          <DialogHeader>
            <DialogTitle testID={id("title")}>{t("sessions.moveSession.title")}</DialogTitle>
            <DialogDescription testID={id("description")}>{t("sessions.moveSession.description")}</DialogDescription>
          </DialogHeader>
          <ScrollableOverlay testID={id("list")} frameTestID={id("projects")} outerClass={`max-h-[${windowSize().height * 0.5}px]`} contentClass="gap-0.5" disableHorizontal>
            {projects().map((project) => {
              const current = normalizePath(project.path) === normalizePath(props.sourceDirectory);
              return (
                <View
                  testID={id(`project-${project.id}`)}
                  role="button"
                  class={ROW_CLASS}
                  accessibilityLabel={`${project.displayName} ${project.displayPath}`}
                  disabled={current}
                  onPress={() => { if (!current) moveTo(project.path); }}
                >
                  <Icon name="folder" class="size-4 text-muted-foreground" />
                  <Text class={LABEL_CLASS}>{project.displayName}</Text>
                  <Text class="min-w-0 max-w-[45%] truncate text-[12px] leading-[17px] text-muted-foreground">{project.displayPath}</Text>
                  {current ? <Icon name="check" testID={id("current")} class="size-3.5 text-primary" /> : null}
                </View>
              );
            })}
            {!props.isVSCode ? (
              <View testID={id("choose")} role="button" class={ROW_CLASS} onPress={() => choosingFolder.set(true)}>
                <Icon name="folder-add" class="size-4 text-muted-foreground" />
                <Text class={LABEL_CLASS}>{t("sessions.moveSession.chooseFolder")}</Text>
              </View>
            ) : null}
          </ScrollableOverlay>
        </DialogContent>
      </Dialog>
      {choosingFolder() ? (
        <ProjectPicker
          open
          onOpenChange={choosingFolder.set}
          onProjectAdded={(project: { path: string }) => {
            choosingFolder.set(false);
            moveTo(project.path);
          }}
        />
      ) : null}
    </>
  );
}
