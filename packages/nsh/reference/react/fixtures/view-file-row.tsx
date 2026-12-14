import * as React from "react";

import { FileRow } from "@/components/views/files/view/FileRow";
import { I18nProvider } from "@/lib/i18n";

import { VIEW_FILE_ROW_ROOT, viewFileRowStates } from "../../../src/ui/view-file-row.states";
import type { ViewFileRowState } from "../../../src/ui/view-file-row.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of viewFileRowStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!row) continue;
    row.setAttribute("data-testid", id);
    row.querySelector("button.oc-file-tree-row")?.setAttribute("data-testid", `${id}-row`);
    row.querySelector(".oc-file-tree-row-name")?.setAttribute("data-testid", `${id}-name`);
  }
}

const noop = () => {};

function Row({ state }: { state: ViewFileRowState }) {
  const { props } = state;
  const [contextMenuPath, setContextMenuPath] = React.useState<string | null>(null);
  const [rightClickMenuPath, setRightClickMenuPath] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState(props.isExpanded);
  const [active, setActive] = React.useState(props.isActive);
  const [open, setOpen] = React.useState(props.isOpen);
  return (
    <FileRow
      node={props.node}
      root={VIEW_FILE_ROW_ROOT}
      isExpanded={expanded}
      isActive={active}
      isMobile={props.mobile === true}
      isBrowserClient={props.browserClient === true}
      alwaysShowActions={props.alwaysShowActions}
      depth={props.depth}
      isOpen={open}
      status={props.status}
      badge={props.badge}
      permissions={props.permissions}
      downloadFile={props.download ? async () => {} : undefined}
      contextMenuPath={contextMenuPath}
      setContextMenuPath={setContextMenuPath}
      rightClickMenuPath={rightClickMenuPath}
      setRightClickMenuPath={setRightClickMenuPath}
      onSelect={() => {
        setActive(true);
        setOpen(true);
      }}
      onToggle={() => setExpanded((value) => !value)}
      onRevealPath={noop}
      onOpenDialog={noop}
      canUpload={props.canUpload}
      onPickFiles={noop}
      guestActions={[]}
    />
  );
}

export function ViewFileRowFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {viewFileRowStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Row state={state} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
