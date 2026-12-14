import { useLayoutEffect, useState } from "react";

import { MarkdownMermaid } from "@/components/chat/markdown/MarkdownMermaid";
import { MarkdownPresentationContext } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { MarkdownPresentation } from "@/components/chat/markdown/MarkdownPresentationContext";
import { createMarkdownCodePlugin } from "@/components/chat/markdown/streamdownCode";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import {
  markdownMermaidRows, markdownMermaidStates, mermaidActions, mermaidControls, mermaidInput, mermaidLocale,
} from "../../../src/ui/markdown-mermaid.states";
import { Tagger } from "./tag";

type State = (typeof markdownMermaidStates)[number];
const code = createMarkdownCodePlugin({ isVSCode: false });

function FixtureState({ state }: { state: State }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [title, setTitle] = useState("");
  const ascii = useUIStore((value) => value.mermaidRenderingMode) === "ascii";
  const presentation: MarkdownPresentation = {
    directory: "",
    fileReferences: false,
    fileNavigation: false,
    settled: !mermaidInput(state, ascii).isIncomplete,
    loopbackPreview: false,
    purpose: state.purpose,
    uiBlocks: false,
    svgFences: false,
    settledReply: null,
    guestLinks: null,
    chatTableExpansion: false,
    theme: getDefaultTheme(document.documentElement.style.colorScheme === "dark"),
    mermaidControls: { ...mermaidControls(state), toolbarSlot: slot },
    onShowPopup: state.preview ? (payload) => setTitle(payload.title ?? "") : undefined,
    confirmFile: async () => null,
    code,
  };
  return (
    <div data-testid={`${state.id}-frame`} data-markdown-content="" dir={state.direction} style={{ width: state.width }}>
      {state.controls === "slot" ? (
        <div ref={setSlot} data-testid={`${state.id}-slot`} className="flex h-6 items-center justify-end gap-0.5" />
      ) : null}
      <div className="markdown-content">
        <MarkdownPresentationContext.Provider value={presentation}>
          <MarkdownMermaid {...mermaidInput(state, ascii)} />
        </MarkdownPresentationContext.Provider>
      </div>
      {title ? <div data-testid={`${state.id}-preview`} className="text-[16px] leading-6">{title}</div> : null}
    </div>
  );
}

function Rows() {
  const { t } = useI18n();
  const copied = t("markdownRenderer.code.actions.copiedTitle");
  const tag = (root: HTMLElement) => {
    for (const { id } of markdownMermaidStates) {
      const state = root.querySelector(`[data-testid="${id}-frame"]`);
      for (const part of ["frame", "block", "toolbar", "viewport"] as const) {
        state?.querySelector(`[data-streamdown="mermaid-${part}"]`)?.setAttribute(
          "data-testid", part === "frame" ? id : `${id}-${part}`,
        );
      }
      for (const button of state?.querySelectorAll<HTMLButtonElement>("button") ?? []) {
        const label = button.getAttribute("aria-label");
        const action = label === copied ? "copy" : mermaidActions.find(([, key]) => t(key) === label)?.[0];
        if (action) button.setAttribute("data-testid", `${id}-${action}`);
      }
    }
  };
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <Tagger apply={tag} />
      {markdownMermaidRows.map((row) => (
        <div key={row[0].id} className="flex items-start gap-3">
          {row.map((state) => <FixtureState key={state.id} state={state} />)}
        </div>
      ))}
      <Button
        data-testid="markdown-mermaid-mode"
        size="xs"
        variant="ghost"
        onClick={() => useUIStore.setState({ mermaidRenderingMode: "ascii" })}
      >
        {t("settings.openchamber.visual.option.mermaidRendering.ascii.label")}
      </Button>
    </div>
  );
}

export function MarkdownMermaidFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: mermaidLocale, dictionary: french });
    useUIStore.setState({ mermaidRenderingMode: "svg" });
    setReady(true);
  }, []);
  return ready ? (
    <I18nProvider>
      <TooltipProvider><Rows /></TooltipProvider>
    </I18nProvider>
  ) : null;
}
