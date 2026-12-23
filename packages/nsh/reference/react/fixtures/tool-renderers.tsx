import * as React from "react";
import { OpenCode } from "@opencode/client";

import { renderGlobOutput, renderGrepOutput, renderWebSearchOutput } from "@/components/chat/message/toolRenderers";
import { I18nProvider } from "@/lib/i18n";
import { SyncProvider } from "@/sync/sync-context";

import { toolRenderersStates } from "../../../src/ui/tool-renderers.states";
import type { ToolRenderersState } from "../../../src/ui/tool-renderers.states";

const render = (state: ToolRenderersState) => {
  const options = { unstyled: state.unstyled };
  if (state.kind === "websearch") return renderWebSearchOutput(state.output, options);
  return state.kind === "grep" ? renderGrepOutput(state.output, state.isMobile, options) : renderGlobOutput(state.output, state.isMobile, options);
};

function tag(state: ToolRenderersState, frame: Element) {
  const root = frame.firstElementChild;
  if (!root) return;
  root.setAttribute("data-testid", state.id);
  if (state.kind === "websearch") return;
  const [summary, ...groups] = [...root.children];
  summary?.setAttribute("data-testid", `${state.id}-summary`);
  const group = state.kind === "grep" ? "file" : "dir";
  groups.forEach((element, groupIndex) => {
    element.setAttribute("data-testid", `${state.id}-${group}-${groupIndex}`);
    element.firstElementChild?.setAttribute("data-testid", `${state.id}-${group}-${groupIndex}-path`);
    const items = [...(element.lastElementChild?.children ?? [])];
    items.forEach((item, itemIndex) => item.setAttribute("data-testid", `${state.id}-${group}-${groupIndex}-${state.kind === "grep" ? "match" : "file"}-${itemIndex}`));
  });
}

const sdk = OpenCode.make({ baseUrl: "http://tool-renderers.test", fetch: () => new Promise<Response>(() => {}) });

function Tagger() {
  React.useLayoutEffect(() => {
    for (const state of toolRenderersStates) {
      const frame = document.querySelector(`[data-testid="${state.id}-frame"]`);
      if (frame) tag(state, frame);
    }
  }, []);
  return null;
}

export function ToolRenderersFixture() {
  return (
    <I18nProvider>
      <SyncProvider sdk={sdk} directory="">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {toolRenderersStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              {render(state)}
            </div>
          ))}
        </div>
        <Tagger />
      </SyncProvider>
    </I18nProvider>
  );
}
