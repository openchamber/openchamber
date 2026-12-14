import { useLayoutEffect, useRef } from "react";

import ToolPartDiffPreview from "@/components/chat/message/parts/ToolPartDiffPreview";
import { useUIStore } from "@/stores/useUIStore";

import { toolPartDiffPreviewStates } from "../../../src/ui/tool-part-diff-preview.states";
import { LogoProviders } from "./openchamber-logo";

function tagColumn(column: Element, id: string, side: string) {
  for (const [region, suffix] of [["gutter", "number"], ["content", "code"]]) {
    let row = 1;
    for (const cell of column.querySelector(`[data-${region}]`)?.children ?? []) {
      if (cell.hasAttribute("data-separator")) {
        if (side !== "after" && region === "gutter") {
          cell.querySelector("[data-unmodified-lines]")?.setAttribute("data-testid", `${id}-row-${row}-separator`);
        }
      } else {
        cell.setAttribute("data-testid", `${id}-row-${row}-${side}-${suffix}`);
      }
      row += Number(cell.getAttribute("data-buffer-size") ?? 1);
    }
  }
}

function PreviewFrame({ state }: { state: (typeof toolPartDiffPreviewStates)[number][number] }) {
  const frame = useRef<HTMLDivElement>(null);
  const { id, width, direction, props } = state;
  useLayoutEffect(() => {
    const wrapper = frame.current?.firstElementChild;
    if (!wrapper) return;
    wrapper.setAttribute("data-testid", id);

    const fallback = wrapper.querySelector("pre");
    fallback?.setAttribute("data-testid", `${id}-fallback`);

    const renderer = wrapper.querySelector("diffs-container");
    const shadow = renderer?.shadowRoot;
    if (!renderer || !shadow) return;
    renderer.setAttribute("data-testid", `${id}-renderer`);

    const styles = document.createElement("style");
    const slot = document.createElement("slot");
    shadow.append(slot);
    renderer.after(styles);

    const expose = () => {
      const pre = shadow.querySelector("pre[data-diff]") ?? renderer.querySelector("pre[data-diff]");
      if (!pre) return;
      const css = [
        ...shadow.adoptedStyleSheets.flatMap((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText)),
        ...Array.from(shadow.querySelectorAll("style"), (style) => style.textContent ?? ""),
      ].join("\n").replaceAll(":host", ":scope");
      const scoped = `@layer tool-part-preview { @scope ([data-testid="${id}-renderer"]) { ${css} } }`;
      if (styles.textContent !== scoped) styles.textContent = scoped;
      if (pre.parentNode !== renderer) renderer.append(pre);
      for (const [attribute, side] of [["unified", "unified"], ["deletions", "before"], ["additions", "after"]]) {
        const column = pre.querySelector(`[data-${attribute}]`);
        if (column) tagColumn(column, id, side);
      }
    };
    const observer = new MutationObserver(expose);
    observer.observe(shadow, { subtree: true, childList: true, characterData: true });
    observer.observe(renderer, { subtree: true, childList: true, characterData: true });
    expose();
    return () => {
      observer.disconnect();
      const pre = renderer.querySelector("pre[data-diff]");
      if (pre) shadow.append(pre);
      slot.remove();
      styles.remove();
    };
  }, [id]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <ToolPartDiffPreview diff={props.diff} diffViewMode={props.diffViewMode} />
    </div>
  );
}

export function ToolPartDiffPreviewFixture() {
  useLayoutEffect(() => {
    useUIStore.setState({ editorFontSize: 12 });
  }, []);

  return (
    <LogoProviders>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {toolPartDiffPreviewStates.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <PreviewFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </LogoProviders>
  );
}
