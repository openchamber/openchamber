import { host, platform, signal, View } from "nsh";

import { FileRow } from "../../src/ui/view-file-row";
import { VIEW_FILE_ROW_ROOT, viewFileRowStates } from "../../src/ui/view-file-row.states";
import type { ViewFileRowState } from "../../src/ui/view-file-row.states";
import { probe } from "../probe";

function Row(props: { state: ViewFileRowState }) {
  const { id, props: rowProps } = props.state;
  const contextMenuPath = signal<string | null>(null);
  const expanded = signal(rowProps.isExpanded);
  const active = signal(rowProps.isActive);
  const open = signal(rowProps.isOpen);
  const rightClickMenuPath = signal<string | null>(null);
  return (
    <FileRow
      testID={id}
      node={rowProps.node}
      root={VIEW_FILE_ROW_ROOT}
      isExpanded={expanded()}
      isActive={active()}
      isMobile={rowProps.mobile === true}
      isBrowserClient={rowProps.browserClient === true}
      alwaysShowActions={rowProps.alwaysShowActions}
      depth={rowProps.depth}
      isOpen={open()}
      status={rowProps.status}
      badge={rowProps.badge}
      permissions={rowProps.permissions}
      downloadFile={rowProps.download ? async (path) => probe(`${id}:download:${path}`)() : undefined}
      contextMenuPath={contextMenuPath()}
      setContextMenuPath={(path) => {
        probe(`${id}:contextMenuPath:${path ?? "none"}`)();
        contextMenuPath.set(path);
      }}
      rightClickMenuPath={rightClickMenuPath()}
      setRightClickMenuPath={(path) => {
        probe(`${id}:rightClickMenuPath:${path ?? "none"}`)();
        rightClickMenuPath.set(path);
      }}
      onSelect={(node) => {
        probe(`${id}:select:${node.path}`)();
        active.set(true);
        open.set(true);
      }}
      onToggle={(path) => {
        probe(`${id}:toggle:${path}`)();
        expanded.set(!expanded());
      }}
      onRevealPath={(path) => probe(`${id}:reveal:${path}`)()}
      onOpenDialog={(type, data) => probe(`${id}:dialog:${type}:${data.path}`)()}
      canUpload={rowProps.canUpload}
      onPickFiles={(directory) => probe(`${id}:pick:${directory}`)()}
      guestActions={[]}
      desktopLocalOrigin={host.params.desktop === "true"}
      openDesktopPath={(path) => {
        probe(`${id}:openDesktopPath:${path}`)();
        return Promise.resolve(true);
      }}
    />
  );
}

export function ViewFileRowFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {viewFileRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Row state={state} />
        </View>
      ))}
    </View>
  );
}
