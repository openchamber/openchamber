import { useRef, useState } from "react";

import { IpadSidebarResizeHandle } from "@/apps/IpadSidebarResizeHandle";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { IPAD_RESIZE_FRAME_HEIGHT, ipadSidebarResizeHandleStates, resizeHandleLabel } from "../../../src/ui/ipad-sidebar-resize-handle.states";
import type { IpadSidebarResizeHandleState } from "../../../src/ui/ipad-sidebar-resize-handle.states";

function ResizeFrame({ id, width, direction, props, labelKey, projectName }: IpadSidebarResizeHandleState) {
  const [isResizing, setIsResizing] = useState(props.isResizing);
  const drag = useRef<{ pointer: number; startX: number } | null>(null);
  const [delta, setDelta] = useState(0);
  return (
    <div
      dir={direction}
      data-testid={`${id}-frame`}
      data-drag-delta={delta}
      style={{ position: "relative", width, height: IPAD_RESIZE_FRAME_HEIGHT }}
      ref={(frame) => {
        frame?.firstElementChild?.setAttribute("data-testid", id);
        frame?.firstElementChild?.firstElementChild?.setAttribute("data-testid", `${id}-indicator`);
      }}
    >
      <IpadSidebarResizeHandle
        side={props.side}
        isResizing={isResizing}
        ariaLabel={resizeHandleLabel(arabic[labelKey], projectName)}
        handleProps={{
          onPointerDown: (event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
            drag.current = { pointer: event.pointerId, startX: event.clientX };
            setDelta(0);
            setIsResizing(true);
          },
          onPointerMove: (event) => {
            if (drag.current?.pointer === event.pointerId) setDelta(event.clientX - drag.current.startX);
          },
          onPointerUp: (event) => {
            if (drag.current?.pointer !== event.pointerId) return;
            drag.current = null;
            setIsResizing(false);
          },
          onPointerCancel: (event) => {
            if (drag.current?.pointer !== event.pointerId) return;
            drag.current = null;
            setIsResizing(false);
          },
        }}
      />
    </div>
  );
}

export function IpadSidebarResizeHandleFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {ipadSidebarResizeHandleStates.map((state) => <ResizeFrame key={state.id} {...state} />)}
    </div>
  );
}
