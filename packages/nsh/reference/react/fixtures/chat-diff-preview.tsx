import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DiffPreview, WritePreview } from "@/components/chat/DiffPreview";
import { loadHighlights } from "@/components/chat/markdown/highlightsEngine";

import { diffPreviewStates, writePreviewStates } from "../../../src/ui/chat-diff-preview.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const column = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 } as const;

function LoadingPreview({ children }: { children: ReactElement }) {
  const [markup] = useState(() => renderToStaticMarkup(<LogoProviders>{children}</LogoProviders>));
  return <div data-preview style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: markup }} />;
}

function tagRows(body: Element | undefined, id: string) {
  if (!body) return;
  Array.from(body.children).forEach((row, index) => {
    const rowId = `${id}-row-${index + 1}`;
    row.setAttribute("data-testid", rowId);
    row.children[0]?.setAttribute("data-testid", `${rowId}-number`);
    row.children[1]?.setAttribute("data-testid", `${rowId}-code`);
  });
}

function tagPreviews(root: HTMLElement) {
  const preview = (id: string) => root.querySelector(`[data-testid="${id}-frame"]`)?.querySelector("[data-preview]")?.firstElementChild;
  for (const { id } of diffPreviewStates) {
    const element = preview(id);
    if (!element) continue;
    element.setAttribute("data-testid", id);
    Array.from(element.children).forEach((hunk, index) => {
      const hunkId = `${id}-hunk-${index + 1}`;
      hunk.setAttribute("data-testid", hunkId);
      hunk.children[0]?.setAttribute("data-testid", `${hunkId}-header`);
      tagRows(hunk.children[1], hunkId);
    });
  }
  for (const { id, nativeOnly } of writePreviewStates) {
    if (nativeOnly) continue;
    const element = preview(id);
    if (!element) continue;
    element.setAttribute("data-testid", id);
    element.children[0]?.setAttribute("data-testid", `${id}-header`);
    tagRows(element.children[1], id);
  }
}

function PreviewFrame({ id, width, direction, loading, ready, children }: {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  loading: boolean;
  ready: boolean;
  children: ReactElement;
}) {
  return (
    <div data-testid={ready ? `${id}-frame` : undefined} dir={direction} style={{ width }}>
      {loading
        ? <LoadingPreview>{children}</LoadingPreview>
        : <div data-preview style={{ display: "contents" }}>{children}</div>}
    </div>
  );
}

export function DiffPreviewFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void loadHighlights().then(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  return (
    <LogoProviders>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: 16 }}>
        <div style={column}>
          {diffPreviewStates.map(({ id, width, direction, props, highlighted }) => (
            <PreviewFrame key={id} id={id} width={width} direction={direction} loading={highlighted?.status === "loading"} ready={ready}>
              <DiffPreview {...props} />
            </PreviewFrame>
          ))}
        </div>
        <div style={column}>
          {writePreviewStates.filter(({ nativeOnly }) => !nativeOnly).map(({ id, width, direction, props, highlighted }) => (
            <PreviewFrame key={id} id={id} width={width} direction={direction} loading={highlighted?.status === "loading"} ready={ready}>
              <WritePreview {...props} />
            </PreviewFrame>
          ))}
        </div>
        {ready && <Tagger apply={tagPreviews} />}
      </div>
    </LogoProviders>
  );
}
