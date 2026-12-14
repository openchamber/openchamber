import * as React from "react";

import { MemoizedFileRow } from "@/components/layout/sidebarFilesTree/FileRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { FILE_ROW_ROOT, fileRowNoPermissions, fileRowPermissions, sidebarFilesTreeFileRowStates } from "../../../src/ui/sidebar-files-tree-file-row.states";
import type { SidebarFilesTreeFileRowFixtureState } from "../../../src/ui/sidebar-files-tree-file-row.states";

const noop = () => undefined;
const download = () => Promise.resolve();
const guestActions: never[] = [];

function tagRows(root: HTMLElement) {
  for (const state of sidebarFilesTreeFileRowStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    row.querySelector("button")?.setAttribute("data-testid", `${state.id}-button`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagRows(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

function Row({ state }: { state: SidebarFilesTreeFileRowFixtureState }) {
  const [expanded, setExpanded] = React.useState(state.isExpanded === true);
  const [active, setActive] = React.useState(state.isActive === true);
  const [open, setOpen] = React.useState(state.isOpen === true);
  const onToggle = React.useCallback(() => setExpanded((value) => !value), []);
  const onSelect = React.useCallback(() => {
    setActive(true);
    setOpen(true);
  }, []);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <MemoizedFileRow
        node={state.node}
        root={FILE_ROW_ROOT}
        isExpanded={expanded}
        isActive={active}
        isBrowserClient={state.readOnly === true || state.browserClient === true}
        depth={state.depth}
        isOpen={open}
        status={state.status}
        badge={state.badge}
        isDropTarget={state.isDropTarget === true}
        isDragSource={state.isDragSource === true}
        canUpload={state.readOnly !== true}
        canMove={state.readOnly !== true}
        permissions={state.readOnly ? fileRowNoPermissions : fileRowPermissions}
        downloadFile={state.readOnly ? undefined : download}
        onSelect={onSelect}
        onToggle={onToggle}
        onRevealPath={noop}
        onOpenDialog={noop}
        onSetDropTarget={noop}
        onDropFiles={noop}
        onPickFiles={noop}
        onMoveDragChange={noop}
        onSetMoveDropTarget={noop}
        onMoveDrop={noop}
        guestActions={guestActions}
      />
    </div>
  );
}

export function MemoizedFileRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
          {sidebarFilesTreeFileRowStates.map((state) => <Row key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
