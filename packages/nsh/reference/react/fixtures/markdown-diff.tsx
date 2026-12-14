import { useLayoutEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MarkdownDiff } from "@/components/chat/markdown/MarkdownDiff";
import { useUIStore } from "@/stores/useUIStore";

import { markdownDiffStates } from "../../../src/ui/markdown-diff.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const states = Object.values(markdownDiffStates);

function tagDiffs(root: HTMLElement) {
  for (const { id, preview } of states) {
    const body = root.querySelector<HTMLElement>(
      `[data-testid="${id}-frame"] [data-streamdown="code-block-body"]`,
    );
    if (!body) continue;
    body.dataset.testid = id;
    const plain = body.querySelector<HTMLElement>(":scope > pre");
    if (plain) {
      plain.dataset.testid = preview === "invalid" ? `${id}-preview` : `${id}-plain`;
      continue;
    }

    for (const [index, entry] of Array.from(body.children).entries()) {
      if (!(entry instanceof HTMLElement)) continue;
      const fileID = `${id}-preview-file-${index + 1}`;
      entry.dataset.testid = fileID;
      const title = entry.querySelector<HTMLElement>(":scope > .typography-meta");
      if (title) title.dataset.testid = `${fileID}-title`;
    }
  }
}

export function MarkdownDiffFixture() {
  useLayoutEffect(() => {
    const { editorFontSize } = useUIStore.getState();
    useUIStore.setState({ editorFontSize: 12 });
    return () => useUIStore.setState({ editorFontSize });
  }, []);

  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, padding: 12 }}>
        {states.map(({ id, width, direction, preview, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            {preview === "pending"
              ? <div dir="ltr" dangerouslySetInnerHTML={{ __html: renderToStaticMarkup(<MarkdownDiff {...props} />) }} />
              : <div dir="ltr"><MarkdownDiff {...props} /></div>}
          </div>
        ))}
      </div>
      <Tagger apply={tagDiffs} />
    </LogoProviders>
  );
}
