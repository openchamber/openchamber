import type { ReactNode } from "react";

import {
  ExportSafeImage,
  ExportSafeSource,
  ExportSafeVideo,
  MarkdownBodyParagraph,
  MarkdownListItem,
  MarkdownStrong,
  MarkdownSummary,
} from "@/components/chat/markdown/MarkdownBodyComponents";
import { MarkdownPresentationContext } from "@/components/chat/markdown/MarkdownPresentationContext";
import { I18nProvider } from "@/lib/i18n";

import { markdownBodyComponentsStates } from "../../../src/ui/markdown-body-components.states";
import type { MarkdownBodyComponentsState } from "../../../src/ui/markdown-body-components.states";
import { Tag } from "./tag";

const presentation = (purpose: "copy" | "image" | undefined) => ({
  directory: "",
  fileReferences: false,
  fileNavigation: false,
  settled: true,
  loopbackPreview: false,
  purpose,
  uiBlocks: false,
  svgFences: false,
  settledReply: null,
  guestLinks: null,
  chatTableExpansion: false,
});

function render(state: MarkdownBodyComponentsState): ReactNode {
  switch (state.kind) {
    case "image":
      return <ExportSafeImage src={state.src} alt={state.alt} data-oc-media-source={state.mediaSource} />;
    case "video":
      return <ExportSafeVideo src={state.src} title={state.title} data-oc-media-source={state.mediaSource} />;
    case "source":
      return <ExportSafeSource src={state.src} />;
    case "paragraph":
      return <MarkdownBodyParagraph node={state.node}>{state.node.tagName === "p" && state.node.children[0]?.type === "element" && state.node.children[0].tagName === "code" ? <code data-streamdown="inline-code">{state.text}</code> : state.text}</MarkdownBodyParagraph>;
    case "strong":
      return <MarkdownStrong>{state.text}</MarkdownStrong>;
    case "list-item":
      return <ul><Tag id={state.id}><MarkdownListItem>{state.text}</MarkdownListItem></Tag></ul>;
    case "summary":
      return <details open={state.open}><MarkdownSummary data-testid={state.id}>{state.text}</MarkdownSummary></details>;
  }
}

function tagged(state: MarkdownBodyComponentsState): ReactNode {
  if (state.kind === "list-item" || state.kind === "summary") return render(state);
  if ("purpose" in state && state.purpose || state.kind === "strong") return <Tag id={state.id}>{render(state)}</Tag>;
  if (state.kind === "paragraph") return <Tag id={state.id.endsWith("-plain") ? `${state.id}-paragraph` : state.id}>{render(state)}</Tag>;
  return (
    <span style={{ display: "contents" }} ref={(el) => el?.querySelector("[data-oc-media-label]")?.setAttribute("data-testid", `${state.id}-label`)}>
      {render(state)}
    </span>
  );
}

export function ExportSafeImageFixture() {
  return (
    <I18nProvider>
      <div className="markdown-content" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {markdownBodyComponentsStates.map((state) => (
          <div key={state.id} dir={"direction" in state ? state.direction : undefined} data-testid={`${state.id}-frame`} style={{ width: 320 }}>
            <MarkdownPresentationContext.Provider value={presentation("purpose" in state ? state.purpose : undefined)}>
              {tagged(state)}
            </MarkdownPresentationContext.Provider>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
