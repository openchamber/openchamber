import { cleanup, computed, context, keymap, Overlay, signal, untracked, View } from "nsh";
import type { GestureResponderEvent, JSX, TouchPoint, ViewRef } from "nsh";

import { FOCUS_FILL } from "./focus";
import { LISTED_ROW_GAP } from "./listed-session-row";
import { singleFlight, type ListBounds, type RowDragScroll } from "./row-drag-scroll";

type Point = { x: number; y: number };
type Rect = Point & { width: number; height: number };

type SessionFolderDropTarget = {
  folderId: string;
  scopeKey: string;
  ownerKey: string;
};

type DragSession = {
  sessionId: string;
  ownerKey: string | null;
  sessionDirectory: string | null;
  sessionTitle: string;
};

type Source = {
  id: string;
  pointerId: number;
  node: ViewRef | null;
  session: () => DragSession;
  archived: () => boolean;
};
type Target = {
  data: () => { folderId: string; scopeKey: string; ownerKey: string | null };
  disabled: () => boolean;
  node: ViewRef | null;
  rect: Rect | null;
};

type Scope = {
  active: () => Source | null;
  over: () => Target | null;
  register: (target: Target) => () => void;
  start: (source: Source, point: Point) => boolean;
  move: (source: Source, point: Point) => void;
  end: (source: Source, point: Point | null) => void;
};

const SessionFolderOwnersContext = context<(() => ReadonlySet<string>) | null>(null);
const SessionFolderDndContext = context<Scope | null>(null);

export type SessionFolderOwnersProviderProps = {
  ownerKeys: readonly string[];
  children: JSX.Element;
};

export function SessionFolderOwnersProvider(props: SessionFolderOwnersProviderProps) {
  const owners = computed(() => new Set(props.ownerKeys));
  return <SessionFolderOwnersContext.Provider value={owners}>{props.children}</SessionFolderOwnersContext.Provider>;
}

export type DraggableSessionRowProps = {
  sessionId: string;
  dragKey?: string;
  ownerKey?: string | null;
  sessionDirectory: string | null;
  sessionTitle: string;
  archivedBucket?: boolean;
  canStartDrag?: (event: GestureResponderEvent) => boolean;
  children: JSX.Element;
  testID?: string;
};

export function DraggableSessionRow(props: DraggableSessionRowProps) {
  const owners = SessionFolderOwnersContext();
  const scope = SessionFolderDndContext();
  const ownerKey = () => props.ownerKey ?? null;
  const archived = () => props.archivedBucket === true;
  const disabled = () => {
    const owner = ownerKey();
    return archived() || (owners !== null && (owner === null || !owners().has(owner)));
  };
  const id = () => props.dragKey ?? props.sessionId;
  const isDragging = () => scope?.active()?.id === id();
  let node: ViewRef | null = null;
  let source: Source | null = null;
  let pending: GestureResponderEvent | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearPending = () => {
    pending = null;
    clearTimeout(timer);
    timer = undefined;
  };

  const lift = (start: GestureResponderEvent) => {
    clearPending();
    if (!scope) return false;
    const picked: Source = {
      id: id(),
      pointerId: start.identifier,
      node,
      archived,
      session: () => ({ sessionId: props.sessionId, ownerKey: ownerKey(), sessionTitle: props.sessionTitle, sessionDirectory: props.sessionDirectory }),
    };
    if (!scope.start(picked, pointAt(start))) return false;
    source = picked;
    return true;
  };

  const finish = (point: Point | null) => {
    clearPending();
    if (source) scope?.end(source, point);
    source = null;
  };
  cleanup(() => finish(null));

  return (
    <View
      ref={(view) => { node = view; }}
      testID={props.testID}
      role={disabled() ? undefined : "button"}
      focusable={disabled() ? undefined : true}
      accessibilityState={{ pressed: isDragging() ? true : undefined }}
      class={`${FOCUS_FILL}${isDragging() ? " opacity-30" : ""}`}
      onTouchStart={(event) => {
        if (event.touches.length !== 1) {
          clearPending();
          return;
        }
        if (!scope || disabled() || event.pointerType === "pen" || props.canStartDrag?.(event) === false) return;
        clearPending();
        pending = event;
        if (event.pointerType === "touch") timer = setTimeout(() => lift(event), 200);
      }}
      onMoveShouldSetResponder={(event) => {
        if (source && scope?.active() === source) return event.identifier === source.pointerId;
        if (!pending || event.identifier !== pending.identifier) return false;
        const distance = Math.hypot(event.pageX - pending.pageX, event.pageY - pending.pageY);
        if (event.pointerType === "mouse") return distance > 4 && lift(pending);
        if (event.timestamp - pending.timestamp >= 200) return lift(pending);
        if (distance > 6) clearPending();
        return false;
      }}
      onResponderGrant={(event) => {
        if (source?.pointerId === event.identifier) scope?.move(source, pointAt(event));
        return true;
      }}
      onResponderMove={(event) => { if (source?.pointerId === event.identifier) scope?.move(source, pointAt(event)); }}
      onResponderRelease={(event) => finish(source?.pointerId === event.identifier ? pointAt(event) : null)}
      onResponderReject={() => finish(null)}
      onResponderTerminate={() => finish(null)}
      onResponderTerminationRequest={() => false}
      onTouchEnd={(event) => {
        const released = event.changedTouches.find(({ identifier }) => identifier === (source?.pointerId ?? pending?.identifier));
        if (released) finish(pointAt(released));
      }}
      onTouchCancel={() => finish(null)}
    >
      {props.children}
    </View>
  );
}

export type DroppableFolderWrapperProps = {
  folderId: string;
  scopeKey: string;
  ownerKey: string | null;
  disabled?: boolean;
  isArchivedFolderScope?: boolean;
  children: (droppableRef: (node: ViewRef | null) => void, isOver: boolean) => JSX.Element;
};

export function DroppableFolderWrapper(props: DroppableFolderWrapperProps) {
  const scope = SessionFolderDndContext();
  const target: Target = {
    data: () => ({ folderId: props.folderId, scopeKey: props.scopeKey, ownerKey: props.ownerKey }),
    disabled: () => props.disabled === true || props.isArchivedFolderScope === true,
    node: null,
    rect: null,
  };
  const unregister = scope?.register(target);
  if (unregister) cleanup(unregister);
  const setNode = (node: ViewRef | null) => { target.node = node; };
  const isOver = computed(() => !target.disabled() && scope?.over() === target && scope.active()?.session().ownerKey === props.ownerKey);
  return <>{props.children(setNode, isOver())}</>;
}

export type SessionFolderDndScopeProps = {
  scopeKey: string | null;
  ownerKey?: string | null;
  hasFolders: boolean;
  renderDragPreview?: (source: DragSession) => JSX.Element;
  dragListBounds?: ListBounds;
  dragScroll?: RowDragScroll;
  onSessionDroppedOnFolder: (sessionId: string, target: SessionFolderDropTarget, sourceOwnerKey: string) => void;
  children: JSX.Element;
};

const pointAt = (event: TouchPoint): Point => ({ x: event.pageX, y: event.pageY });

async function measure(view: ViewRef | null): Promise<Rect | null> {
  const measured = await view?.measure();
  return measured ? { ...measured.pagePosition, ...measured.bounds.size } : null;
}

function distanceToTarget({ x, y }: Point, rect: Rect) {
  const left = x - rect.x;
  const top = y - rect.y;
  const right = rect.width - left;
  const bottom = rect.height - top;
  if (left < 0 || top < 0 || right < 0 || bottom < 0) return Infinity;
  return Math.round(2500 * (Math.hypot(left, top) + Math.hypot(left, bottom) + Math.hypot(right, top) + Math.hypot(right, bottom)));
}

export function SessionFolderDndScope(props: SessionFolderDndScopeProps) {
  const active = signal<Source | null>(null);
  const over = signal<Target | null>(null);
  const preview = signal<{ rect: Rect; startY: number; session: DragSession } | null>(null);
  const pointerY = signal(0);
  const targets = new Set<Target>();
  let pointer: Point | null = null;
  let unbindEscape: (() => void) | undefined;
  let mounted = true;
  let dragVersion = 0;

  const hitTest = (point: Point) => {
    let winner: Target | null = null;
    let distance = Infinity;
    for (const target of targets) {
      if (target.disabled() || !target.rect) continue;
      const next = distanceToTarget(point, target.rect);
      if (next >= distance) continue;
      winner = target;
      distance = next;
    }
    return winner;
  };

  const measureTargets = async (version: number) => {
    await Promise.all([...targets].map(async (target) => {
      const node = target.node;
      const rect = await measure(node);
      if (mounted && dragVersion === version && node === target.node) target.rect = rect;
    }));
  };

  const rescan = singleFlight(async () => {
    await measureTargets(dragVersion);
    if (mounted && active() && pointer) over.set(hitTest(pointer));
  });

  const clear = () => {
    if (active()) props.dragScroll?.end();
    pointer = null;
    unbindEscape?.();
    unbindEscape = undefined;
    active.set(null);
    over.set(null);
    preview.set(null);
  };
  cleanup(() => {
    mounted = false;
    clear();
  });

  const scope: Scope = {
    active,
    over,
    register: (target) => {
      targets.add(target);
      if (untracked(active)) rescan();
      return () => {
        targets.delete(target);
        if (over() === target) over.set(null);
      };
    },
    start: (source, point) => {
      if (!props.scopeKey || active()) return false;
      dragVersion += 1;
      pointer = point;
      pointerY.set(point.y);
      active.set(source);
      props.dragScroll?.begin(point.y, rescan);
      unbindEscape = keymap.bind("escape", () => scope.end(source, null), { when: "always", overFocused: true });
      for (const target of targets) target.rect = null;
      rescan();
      if (props.renderDragPreview) {
        const session = source.session();
        void measure(source.node).then((rect) => {
          if (!mounted || active() !== source || !rect) return;
          const row = { ...rect, y: rect.y + LISTED_ROW_GAP, height: rect.height - 2 * LISTED_ROW_GAP };
          preview.set({ rect: row, startY: point.y, session });
        });
      }
      return true;
    },
    move: (source, point) => {
      if (active() !== source) return;
      pointer = point;
      pointerY.set(point.y);
      props.dragScroll?.move(point.y);
      over.set(hitTest(point));
      rescan();
    },
    end: (source, point) => {
      if (active() !== source) return;
      const { sessionId, ownerKey } = source.session();
      clear();
      const version = ++dragVersion;
      if (!point || !sessionId || !ownerKey || source.archived()) return;
      void measureTargets(version).then(() => {
        if (!mounted || dragVersion !== version || !props.scopeKey || (props.ownerKey && ownerKey !== props.ownerKey)) return;
        const target = hitTest(point)?.data();
        if (!target?.folderId || !target.scopeKey || !target.ownerKey || target.ownerKey !== ownerKey) return;
        props.onSessionDroppedOnFolder(sessionId, { ...target, ownerKey: target.ownerKey }, ownerKey);
      });
    },
  };

  const previewTop = (rect: Rect, startY: number) => {
    const y = rect.y + pointerY() - startY;
    const bounds = props.dragScroll?.bounds() ?? props.dragListBounds;
    return bounds ? Math.min(Math.max(y, bounds.top), bounds.bottom - rect.height) : y;
  };

  return <>
    {props.scopeKey ? <SessionFolderDndContext.Provider value={scope}>{props.children}</SessionFolderDndContext.Provider> : props.children}
    {(() => {
      const shown = preview();
      if (!props.hasFolders || !shown) return null;
      const content = props.renderDragPreview?.(shown.session);
      if (content == null) return null;
      return (
        <Overlay
          style={{ top: previewTop(shown.rect, shown.startY), left: shown.rect.x, width: shown.rect.width, height: shown.rect.height, pointerEvents: "box-only" }}
        >
          <View accessibilityElementsHidden class="h-full" style={{ pointerEvents: "none" }}>{content}</View>
        </Overlay>
      );
    })()}
  </>;
}
