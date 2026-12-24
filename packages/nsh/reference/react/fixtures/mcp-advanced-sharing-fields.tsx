import { useCallback, useState } from "react";

import { McpAdvancedSharingFields } from "@/components/sections/mcp/McpAdvancedSharingFields";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { mcpAdvancedSharingFieldsStates } from "../../../src/ui/mcp-advanced-sharing-fields.states";
import type { McpAdvancedSharingFieldsState } from "../../../src/ui/mcp-advanced-sharing-fields.states";
import { Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id } of mcpAdvancedSharingFieldsStates) {
    const fields = root.querySelector(`[data-testid="${id}"]`);
    if (!fields) continue;
    const triggers = fields.querySelectorAll('[data-slot="select-trigger"], button[role="combobox"]');
    triggers[0]?.setAttribute("data-testid", `${id}-codemode`);
    triggers[1]?.setAttribute("data-testid", `${id}-pool`);
    fields.querySelector('input:not([aria-hidden="true"])')?.setAttribute("data-testid", `${id}-cwd`);
  }
}

function Fields({ state }: { state: McpAdvancedSharingFieldsState }) {
  const [codemode, setCodemode] = useState(state.props.codemode);
  const [pool, setPool] = useState(state.props.pool);
  const [cwd, setCwd] = useState(state.props.cwd);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <div data-testid={state.id} className="@container flex flex-col">
        <McpAdvancedSharingFields
          mcpType={state.props.mcpType}
          codemode={codemode}
          pool={pool}
          cwd={cwd}
          onCodemodeChange={setCodemode}
          onPoolChange={setPool}
          onCwdChange={setCwd}
          onCommit={() => undefined}
        />
      </div>
    </div>
  );
}

export function McpAdvancedSharingFieldsFixture() {
  const apply = useCallback(tagParts, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {mcpAdvancedSharingFieldsStates.map((state) => <Fields key={state.id} state={state} />)}
          <Tagger apply={apply} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
