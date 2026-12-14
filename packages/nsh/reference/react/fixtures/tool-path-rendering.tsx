import { renderAnimatedPathWithIcon, renderPathLikeGitChanges } from "@/components/chat/message/parts/toolRow/toolPathRendering";
import { I18nProvider } from "@/lib/i18n";

import { toolPathRenderingStates } from "../../../src/ui/tool-path-rendering.states";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagAll = (fixture: HTMLElement) => {
  for (const state of toolPathRenderingStates) {
    const root = fixture.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    const { id } = state;
    tag(root, id);
    const slash = state.path.lastIndexOf("/") !== -1;
    const absolute = state.path.startsWith("/");
    if (state.kind === "git") {
      if (!slash) continue;
      const parts = [...root.children];
      if (absolute) tag(parts.shift(), `${id}-root`);
      tag(parts[0], `${id}-dir`);
      tag(parts[1], `${id}-name`);
      continue;
    }
    const parts = [...root.children];
    if (state.showFileIcons) tag(parts.shift(), `${id}-icon`);
    if (!slash) {
      tag(parts[0], `${id}-name`);
      continue;
    }
    const path = parts[0];
    tag(path, `${id}-path`);
    const inner = [...(path?.children ?? [])];
    if (absolute) tag(inner.shift(), `${id}-root`);
    tag(inner[0], `${id}-dir`);
    tag(inner[1], `${id}-slash`);
    tag(inner[2], `${id}-name`);
  }
};

export function ToolPathRenderingFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagAll} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {toolPathRenderingStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", alignItems: "center" }}>
            {state.kind === "git"
              ? renderPathLikeGitChanges(state.path, state.grow)
              : renderAnimatedPathWithIcon(state.path, state.animate, state.grow, state.showFileIcons)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
