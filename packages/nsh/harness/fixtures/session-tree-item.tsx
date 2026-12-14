import { cleanup, host, keymap, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { SessionTreeItem } from "../../src/ui/session-tree-item";
import type { SessionTreeItemProps } from "../../src/ui/session-tree-item";
import { child, parent, SESSION_TREE, treeState, workflowChild } from "../../src/ui/session-tree-item.states";
import { probe } from "../probe";

export function SessionTreeItemFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = treeState(String(host.params.unit ?? ""));
  const expansionKey = `project:${state.archived ? "archived" : "active"}:${state.node.session.id}`;
  const expanded = signal(new Set(state.expanded ? [expansionKey] : []));
  const editing = signal<string | null>(state.editing ? state.node.session.id : null);
  const editingRow = signal<string | null>(state.editing ? expansionKey : null);
  const title = signal(state.node.session.title);
  const menu = signal<string | null>(null);
  const duplicate = signal(state.duplicate === true);
  const ready = signal(!state.locale);
  useUIStore.getState().setShowDeletionDialog(true);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  if (state.duplicate) cleanup(keymap.bind("mod+j", () => duplicate.set(!duplicate()), { when: "always", overFocused: true }));
  const pinned = new Set(state.duplicate ? [state.node.session.id] : []);
  const base: SessionTreeItemProps = {
    node: state.node, groupDirectory: state.node.session.directory, projectId: "tree-fixture",
    pinnedSessionIds: pinned, detailed: state.detailed, archivedBucket: state.archived,
    alwaysShowActions: true, mobileVariant: state.mobile || state.duplicate === true, allowReselect: false,
    get expandedParents() { return expanded(); },
    get editingId() { return editing(); },
    get editingRowKey() { return editingRow(); },
    get editTitle() { return title(); },
    get openSidebarMenuKey() { return menu(); },
    setEditingId: editing.set, setEditingRowKey: editingRow.set, setEditTitle: title.set, setOpenSidebarMenuKey: menu.set,
    toggleParent: (key) => {
      const next = new Set(expanded());
      if (next.has(key)) next.delete(key);
      else next.add(key);
      expanded.set(next);
    },
    startFolderRename: () => undefined,
    selectSession: (id, directory) => probe(`select:${id}:${directory}`)(),
    onSessionSelected: (id) => probe(`selected:${id}`)(),
    onRenameSession: (id, text) => probe(`rename:${id}:${text}`)(),
    listedChildrenFor: (node) => node === parent && !state.hideSubagents ? [child] : [],
    resolveDescendantIds: (node) => node === parent ? [child.session.id, workflowChild.session.id] : [],
    onRemoveSession: (removal) => probe(`remove:${removal.archivedBucket}:${removal.session.id}:${removal.descendantIds.join(",")}`)(),
    renderChildren: !state.omitChildren,
  };
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 360, minHeight: 100, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      <SessionTreeItem {...base} testID={SESSION_TREE} />
      {duplicate() ? <SessionTreeItem {...base} rowKey="pinned" renderContext="mixed-compact" repeat mobileVariant={false} testID={`${SESSION_TREE}-pinned`} /> : null}
    </View>
  ) : null;
}
