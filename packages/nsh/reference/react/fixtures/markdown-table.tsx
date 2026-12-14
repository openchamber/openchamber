import { useLayoutEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { defaultComponents } from "streamdown";

import { ChatTranscriptContext } from "@/components/chat/column/ChatTranscriptContext";
import { MarkdownPresentationContext } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { MarkdownPresentation } from "@/components/chat/markdown/MarkdownPresentationContext";
import { MarkdownTable, MarkdownTableCell } from "@/components/chat/markdown/MarkdownTable";
import { createMarkdownCodePlugin } from "@/components/chat/markdown/streamdownCode";
import { I18nProvider } from "@/lib/i18n";
import { saveColumnWidths } from "@/lib/columnWidthMemory";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import { CHAT_WIDTH, markdownTableColumns } from "../../../src/ui/markdown-table.states";
import type { MarkdownTableState } from "../../../src/ui/markdown-table.states";

type Node = MarkdownTableState["node"];
type Child = Node["children"][number];
const elements = (node: Node) => node.children.filter((child): child is Node => child.type === "element");

const code = createMarkdownCodePlugin({ isVSCode: false });

function columnStyle(width: number | undefined): (CSSProperties & { "--fixture-column-width": string }) | undefined {
  return width === undefined ? undefined : { "--fixture-column-width": `${width}px` };
}

function inline(node: Child, key: number): ReactNode {
  if (node.type === "text") return node.value;
  if (node.type !== "element") return null;
  return node.tagName === "a"
    ? <a key={key} href={String(node.properties.href)}>{node.children.map(inline)}</a>
    : <code key={key}>{node.children.map(inline)}</code>;
}

function TableCase({ state }: { state: MarkdownTableState }) {
  const { id, width, node, purpose, chat, nested, dir, settled, natural, resize } = state;
  const presentation: MarkdownPresentation = {
    directory: "",
    fileReferences: false,
    fileNavigation: false,
    settled: settled !== false,
    loopbackPreview: false,
    purpose,
    uiBlocks: false,
    svgFences: false,
    settledReply: null,
    guestLinks: null,
    tableWidthScope: resize ? id : undefined,
    chatTableExpansion: chat === true,
    theme: getDefaultTheme(document.documentElement.style.colorScheme === "dark"),
    mermaidControls: {},
    confirmFile: async () => null,
    code,
  };
  let rowIndex = 0;
  const rendered = (
    <MarkdownTable node={node} dir={dir} data-testid={`${id}-table`}>
      {elements(node).map((section) => {
        const Section = section.tagName === "thead" ? defaultComponents.thead : defaultComponents.tbody;
        return (
          <Section key={section.tagName} node={section}>
            {elements(section).map((row) => {
              const rowId = `${id}-row-${rowIndex}`;
              const cellPrefix = `${id}-cell-${rowIndex++}`;
              return (
                <defaultComponents.tr key={rowId} node={row} data-testid={rowId}>
                  {elements(row).map((cell, index) => (
                    <MarkdownTableCell
                      key={index}
                      node={cell}
                      data-testid={`${cellPrefix}-${index}`}
                      style={columnStyle(natural?.[index])}
                    >
                      {cell.children.map(inline)}
                    </MarkdownTableCell>
                  ))}
                </defaultComponents.tr>
              );
            })}
          </Section>
        );
      })}
    </MarkdownTable>
  );
  return (
    <div dir={dir ?? "ltr"} data-testid={`${id}-frame`} data-scrollbar={chat ? "chat" : undefined} style={{ width: chat ? CHAT_WIDTH : width }}>
      <div data-message-id={chat ? id : undefined}>
        <div className={chat ? "chat-message-column" : undefined} style={{ width, paddingInline: 0 }}>
          <div className="markdown-content" style={{ display: "flow-root" }}>
            <ChatTranscriptContext.Provider value={chat === true}>
              <MarkdownPresentationContext.Provider value={presentation}>
                {nested ? <blockquote style={{ margin: 0, padding: 0, border: 0, fontStyle: "normal" }}>{rendered}</blockquote> : rendered}
              </MarkdownPresentationContext.Provider>
            </ChatTranscriptContext.Provider>
          </div>
        </div>
      </div>
    </div>
  );
}

function tagFixture(root: HTMLElement) {
  for (const state of markdownTableColumns.flat()) {
    const { id } = state;
    const wrapper = root.querySelector(`[data-testid="${id}-table"]`)?.closest('[data-streamdown="table-wrapper"]');
    wrapper?.setAttribute("data-testid", id);
    wrapper?.querySelector(".overlay-scrollbar-wrapper")?.setAttribute("data-testid", `${id}-scroller`);
    const controls = wrapper?.querySelector('[data-streamdown="table-controls"]');
    controls?.setAttribute("data-testid", `${id}-controls`);
    const triggers = Array.from(controls?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const roles = triggers.length === 4 ? ["expand", "wrap", "copy", "download"] : ["wrap", "copy", "download"];
    triggers.forEach((trigger, index) => {
      const part = roles[index];
      const testID = `${id}-${part}`;
      trigger.dataset.testid = testID;
      const popup = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
      if (popup?.getAttribute("data-slot") === "dropdown-menu-content") {
        popup.setAttribute("data-testid", `${testID}-menu`);
        [...popup.querySelectorAll('[role="menuitem"]')].forEach((item, index) => {
          const formats = part === "copy" ? ["csv", "tsv", "md"] : ["csv", "md"];
          item.setAttribute("data-testid", `${testID}-${formats[index]}`);
        });
      }
    });
    wrapper?.querySelectorAll('[role="separator"]').forEach((handle) => {
      const cellId = handle.closest("th")?.getAttribute("data-testid");
      if (cellId) handle.setAttribute("data-testid", `${cellId}-resize`);
    });
  }
  for (const popup of document.querySelectorAll('[data-slot="tooltip-content"]')) {
    const trigger = [...root.querySelectorAll('button[data-testid]')].find((button) =>
      button.getAttribute("aria-describedby")?.split(" ").includes(popup.id)
      || (button.matches(":hover, :focus-visible") && button.getAttribute("aria-label") === popup.textContent));
    if (trigger) popup.setAttribute("data-testid", `${trigger.dataset.testid}-tooltip`);
  }
}

export function MarkdownTableCellFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousWrap = useUIStore.getState().tableCellWrap;
    useUIStore.setState({ tableCellWrap: true });
    const previousWidths = localStorage.getItem("openchamber.columnWidths.v1");
    saveColumnWidths("markdown-table-resizable#ItemStatus", { 0: 124 });
    const write = Object.getOwnPropertyDescriptor(navigator.clipboard, "writeText");
    const exec = document.execCommand;
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async (text: string) => {
        if (text.includes("Clipboard denied")) throw new Error("Clipboard denied");
      },
    });
    document.execCommand = (command) => command === "copy" ? false : exec.call(document, command);
    const root = document.getElementById("fixture");
    const observer = new MutationObserver(() => { if (root) tagFixture(root); });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls", "aria-describedby"] });
    setReady(true);
    return () => {
      observer.disconnect();
      useUIStore.setState({ tableCellWrap: previousWrap });
      if (previousWidths === null) localStorage.removeItem("openchamber.columnWidths.v1");
      else localStorage.setItem("openchamber.columnWidths.v1", previousWidths);
      if (write) Object.defineProperty(navigator.clipboard, "writeText", write);
      else Reflect.deleteProperty(navigator.clipboard, "writeText");
      document.execCommand = exec;
    };
  }, []);
  return (
    <I18nProvider>
      <style>{`[data-oc-table-layout="natural"] :is(td, th) { min-width: var(--fixture-column-width, auto); }`}</style>
      <div data-slot="dialog-content" style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: 16 }}>
        {ready && markdownTableColumns.map((column, index) => (
          <div key={index} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <TableCase key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
