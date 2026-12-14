import { host, platform, signal, View } from "nsh";

import { MemoizedFileRow } from "../../src/ui/sidebar-files-tree-file-row";
import { FILE_ROW_ROOT, fileRowNoPermissions, fileRowPermissions, sidebarFilesTreeFileRowStates } from "../../src/ui/sidebar-files-tree-file-row.states";
import type { SidebarFilesTreeFileRowFixtureState } from "../../src/ui/sidebar-files-tree-file-row.states";
import { probe } from "../probe";

function Row(props: { state: SidebarFilesTreeFileRowFixtureState; desktop: boolean }) {
  const state = props.state;
  const desktop = props.desktop;
  const expanded = signal(state.isExpanded === true);
  const active = signal(state.isActive === true);
  const open = signal(state.isOpen === true);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <MemoizedFileRow
        testID={state.id}
        node={state.node}
        root={FILE_ROW_ROOT}
        isExpanded={expanded()}
        isActive={active()}
        isBrowserClient={state.readOnly === true || state.browserClient === true}
        depth={state.depth}
        isOpen={open()}
        status={state.status}
        badge={state.badge}
        isDropTarget={state.isDropTarget === true}
        isDragSource={state.isDragSource === true}
        canUpload={state.readOnly !== true}
        canMove={state.readOnly !== true}
        permissions={state.readOnly ? fileRowNoPermissions : fileRowPermissions}
        downloadFile={state.readOnly ? undefined : (path, options) => {
          probe(`${state.id}:downloadFile:${path}`)();
          probe(`${state.id}:downloadFrom:${options?.directory ?? ""}`)();
          return Promise.resolve();
        }}
        onSelect={(node, options) => {
          probe(`${state.id}:onSelect:${node.path}:${options?.pin === true ? "pin" : "preview"}`)();
          active.set(true);
          open.set(true);
        }}
        onToggle={(path) => {
          probe(`${state.id}:onToggle:${path}`)();
          expanded.set(!expanded());
        }}
        onRevealPath={(path) => probe(`${state.id}:onRevealPath:${path}`)()}
        onOpenDialog={(type, data) => probe(`${state.id}:onOpenDialog:${type}:${data.path}`)()}
        onSetDropTarget={(path) => probe(`${state.id}:onSetDropTarget:${path ?? ""}`)()}
        onDropFiles={(directory) => probe(`${state.id}:onDropFiles:${directory}`)()}
        onPickFiles={(directory) => probe(`${state.id}:onPickFiles:${directory}`)()}
        onMoveDragChange={() => probe(`${state.id}:onMoveDragChange`)()}
        onSetMoveDropTarget={() => probe(`${state.id}:onSetMoveDropTarget`)()}
        onMoveDrop={() => probe(`${state.id}:onMoveDrop`)()}
        guestActions={[]}
        getRevealLabelKey={() => "common.revealPath.finder"}
        desktopLocalOriginActive={desktop}
        openDesktopPath={(path) => {
          probe(`${state.id}:openDesktopPath:${path}`)();
          return Promise.resolve(true);
        }}
      />
    </View>
  );
}

export function MemoizedFileRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const desktop = host.params.desktop === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      {sidebarFilesTreeFileRowStates.map((state) => <Row state={state} desktop={desktop} />)}
    </View>
  );
}
