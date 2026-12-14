import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { IpadSidebarResizeHandle } from "../../src/ui/ipad-sidebar-resize-handle";
import { IPAD_RESIZE_FRAME_HEIGHT, ipadSidebarResizeHandleStates, resizeHandleLabel } from "../../src/ui/ipad-sidebar-resize-handle.states";
import type { IpadSidebarResizeHandleState } from "../../src/ui/ipad-sidebar-resize-handle.states";
import { probe } from "../probe";

function ResizeFrame({ id, width, direction, props, labelKey, projectName }: IpadSidebarResizeHandleState) {
  const isResizing = signal(props.isResizing);
  let startX = 0;
  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height: IPAD_RESIZE_FRAME_HEIGHT, direction }}>
      <IpadSidebarResizeHandle
        testID={id}
        side={props.side}
        isResizing={isResizing()}
        ariaLabel={resizeHandleLabel(t(labelKey), projectName)}
        handleProps={{
          onPointerDown: (event) => {
            startX = event.pageX;
            probe(`${id}:down`)();
            isResizing.set(true);
          },
          onPointerMove: (event) => probe(`${id}:move:${Math.round(event.pageX - startX)}`)(),
          onPointerUp: () => {
            probe(`${id}:up`)();
            isResizing.set(false);
          },
          onPointerCancel: () => {
            probe(`${id}:cancel`)();
            isResizing.set(false);
          },
        }}
      />
    </View>
  );
}

export function IpadSidebarResizeHandleFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ipadSidebarResizeHandleStates.map((state) => <ResizeFrame {...state} />)}
    </View>
  );
}
