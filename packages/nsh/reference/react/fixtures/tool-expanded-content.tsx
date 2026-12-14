import { useLayoutEffect, useState } from "react";

import { ToolExpandedContent } from "@/components/chat/message/parts/toolRow/ToolExpandedContent";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { toolDirectory, toolExpandedContentStates } from "../../../src/ui/tool-expanded-content.states";
import type { ToolExpandedState } from "../../../src/ui/tool-expanded-content.states";
import { Tag, Tagger } from "./tag";

function ToolFixture({ state }: { state: ToolExpandedState }) {
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
      {state.header ? <div ref={setHeader} data-testid={`${state.id}-header`} className="flex items-center" /> : null}
      <Tag id={state.id}>
        <ToolExpandedContent
          part={state.part}
          state={state.part.state}
          currentDirectory={toolDirectory}
          isExpanded={!state.collapsed}
          presentation={state.presentation}
          headerActionsSlot={header}
        />
      </Tag>
    </div>
  );
}

function FixtureContent() {
  const { label, t } = useI18n();
  const tag = (root: HTMLElement) => {
    for (const { id } of toolExpandedContentStates) {
      const frame = root.querySelector(`[data-testid="${id}-frame"]`);
      if (!frame) continue;
      const buttons = [...frame.querySelectorAll("button")];
      const byLabel = (label: string) => buttons.find((button) => button.getAttribute("aria-label") === label);
      byLabel(t("chat.toolPart.openFileAtFirstChange"))?.setAttribute("data-testid", `${id}-diff-fallback-0-file`);
      byLabel(t("chat.toolPart.openFileDiff"))?.setAttribute("data-testid", `${id}-diff-fallback-0-changes`);
      const diff = byLabel(t("chat.toolPart.openFileAtFirstChange"));
      if (diff) {
        (diff.previousElementSibling?.matches("button") ? diff.previousElementSibling : diff.previousElementSibling?.querySelector("button"))
          ?.setAttribute("data-testid", `${id}-diff-fallback-0-mode`);
      }
      buttons.find((button) => [t("chat.toolPart.openchamber.raw.show"), t("chat.toolPart.openchamber.raw.hide")].includes(button.textContent?.trim() ?? ""))
        ?.setAttribute("data-testid", `${id}-raw-toggle`);
    }
  };
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={tag} />
      <Button data-testid="tool-show-uk" onClick={() => void useI18nStore.getState().setLocale("uk")}>{label("uk")}</Button>
      <div className="flex items-start gap-3">
        {[toolExpandedContentStates.slice(0, 11), toolExpandedContentStates.slice(11, 22), toolExpandedContentStates.slice(22)].map((column, index) => (
          <div key={index} className="flex flex-col gap-3">{column.map((state) => <ToolFixture key={state.id} state={state} />)}</div>
        ))}
      </div>
    </div>
  );
}

export function ToolExpandedContentFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    useUIStore.setState({ isMobile: false, diffLayoutPreference: "inline" });
    setReady(true);
    return () => useUIStore.setState(ui);
  }, []);
  return ready ? <I18nProvider><TooltipProvider><FixtureContent /></TooltipProvider></I18nProvider> : null;
}
