import { SyncKinds } from "@/components/sections/account/storage/SyncKinds";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { SYNC_KIND_GROUPS } from "@/lib/account/syncKinds";

import { syncKindsStates } from "../../../src/ui/sync-kinds.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

function tag(root: HTMLElement) {
  for (const state of syncKindsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const list = frame?.firstElementChild;
    if (!list) continue;
    list.setAttribute("data-testid", state.id);
    const present = new Set(Object.keys(state.sync.kinds));
    const groups = SYNC_KIND_GROUPS.map((group) => ({ title: group.title, kinds: group.kinds.filter((kind) => present.has(kind)) })).filter((group) => group.kinds.length > 0);
    const blocks = [...list.children].slice(1);
    groups.forEach((group, index) => {
      const block = blocks[index];
      block?.setAttribute("data-testid", `${state.id}-group-${group.title}`);
      const rows = block?.querySelectorAll('[role="button"][aria-pressed]');
      group.kinds.forEach((kind, at) => {
        const row = rows?.[at];
        const withFooter = row?.nextElementSibling?.classList.contains("ps-6") ? row.parentElement : row;
        withFooter?.setAttribute("data-testid", `${state.id}-${kind}`);
        const buttons = [...(row?.nextElementSibling?.querySelectorAll("button") ?? [])];
        const namespace = state.sync.status?.namespaces[kind];
        const names = [
          ...(namespace?.state === "retired" ? ["bring-back"] : []),
          ...(namespace?.pendingDeletes ? ["confirm-deletes"] : []),
          ...(namespace?.conflicts ?? []).map((conflict) => `resolve-${conflict.key}`),
        ];
        if (withFooter !== row) names.forEach((name, button) => buttons[button]?.setAttribute("data-testid", `${state.id}-${kind}-${name}`));
      });
    });
  }
}

export function SyncKindsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {syncKindsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="@container" style={{ width: state.width }}>
              <SyncKinds sync={state.sync} busy={state.busy} actions={{ onToggle: noop, onConfirmDeletes: noop, onRetire: noop, onResolve: noop }} />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
