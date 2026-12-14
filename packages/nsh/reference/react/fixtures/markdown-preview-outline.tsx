import React from "react";

import { MarkdownWindow } from "@/components/chat/markdown/markdownWindow";
import { MarkdownPreviewOutline } from "@/components/views/MarkdownPreviewOutline";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { lateOutlineHeadings, markdownPreviewOutlineStates } from "../../../src/ui/markdown-preview-outline.states";
import type { MarkdownPreviewOutlineState } from "../../../src/ui/markdown-preview-outline.states";
import { Tagger } from "./tag";

const HEADING_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;
const CONTROL_STYLE = { position: "absolute", bottom: 0, width: 32, height: 24 } as const;

const tag = (element: Element | null, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const { id } of markdownPreviewOutlineStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const command = frame?.querySelector('[data-slot="command"]');
    if (!command) continue;
    tag(command.parentElement, id);
    tag(command, `${id}-command-root`);
    tag(command.querySelector('[data-slot="command-empty"]'), `${id}-command-empty`);
    for (const row of command.querySelectorAll("[cmdk-item]")) {
      const index = row.getAttribute("data-value")?.split("\u0000").at(-1);
      if (index === undefined) continue;
      tag(row, `${id}-command-${index}`);
      tag(row.querySelector("[data-heading-depth]"), `${id}-command-${index}-text`);
    }
  }
};

function WindowedContent() {
  const content = React.useRef<HTMLDivElement | null>(null);
  const [blockWindow] = React.useState(() => new MarkdownWindow());
  const [showDistantHeading, setShowDistantHeading] = React.useState(false);
  React.useLayoutEffect(() => {
    const node = content.current;
    if (!node) return;
    blockWindow.attach(node);
    const unsubscribe = blockWindow.subscribe(() => setShowDistantHeading(blockWindow.isRendered(40)));
    setShowDistantHeading(blockWindow.isRendered(40));
    return () => {
      unsubscribe();
      blockWindow.detach();
    };
  }, [blockWindow]);
  return (
    <div ref={content} data-markdown-content="">
      <h2>{lateOutlineHeadings[0].text}</h2>
      {showDistantHeading ? <h3>{lateOutlineHeadings[1].text}</h3> : null}
    </div>
  );
}

function Frame({ id, width, height, direction, props }: MarkdownPreviewOutlineState) {
  const { label, locale, setLocale, t } = useI18n();
  const interactive = id === "markdown-preview-outline-open";
  const late = id === "markdown-preview-outline-late";
  const [open, setOpen] = React.useState(props.open);
  const [arrived, setArrived] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const onOpenChange = React.useCallback((next: boolean) => {
    if (interactive) setOpen(next);
  }, [interactive]);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width, height }}>
      <div style={{ position: "absolute", width: 1, height: 1, overflowY: "auto", opacity: 0 }}>
        <div ref={containerRef} tabIndex={-1}>
          {late ? (arrived ? <WindowedContent /> : null) : (
            <div data-markdown-content="" hidden>
              {props.headings?.map(({ level, text }) => {
                const Heading = HEADING_TAGS[level - 1] ?? "h6";
                return <Heading key={text}>{text}</Heading>;
              })}
            </div>
          )}
        </div>
      </div>
      <MarkdownPreviewOutline containerRef={containerRef} open={open} onOpenChange={onOpenChange} />
      {interactive ? (
        <>
          <button
            type="button"
            style={{ ...CONTROL_STYLE, insetInlineEnd: 0 }}
            data-testid={`${id}-toggle`}
            data-markdown-outline-toggle=""
            aria-pressed={open}
            aria-label={t("filesView.preview.outline.label")}
            onClick={() => setOpen(!open)}
          />
          <button
            type="button"
            style={{ ...CONTROL_STYLE, bottom: 32, insetInlineEnd: 0 }}
            data-testid={`${id}-outside`}
            aria-label={t("gitView.common.close")}
          />
        </>
      ) : null}
      {late ? (
        <button
          type="button"
          style={{ ...CONTROL_STYLE, insetInlineStart: 0 }}
          data-testid={`${id}-arrive`}
          data-markdown-outline-toggle=""
          aria-label={t("filesView.tree.actions.refreshTitle")}
          onClick={() => setArrived(true)}
        />
      ) : null}
      {direction === "rtl" ? (
        <button
          type="button"
          style={{ ...CONTROL_STYLE, insetInlineEnd: 0 }}
          data-testid={`${id}-locale-${locale}`}
          data-markdown-outline-toggle=""
          aria-label={label("he")}
          onClick={() => void setLocale("he")}
        />
      ) : null}
    </div>
  );
}

export function MarkdownPreviewOutlineFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {markdownPreviewOutlineStates.map((state) => <Frame key={state.id} {...state} />)}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
