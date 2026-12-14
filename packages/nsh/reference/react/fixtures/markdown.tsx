import { MarkdownContent } from "@/share-document/shims/markdown";

import { markdownColumns, markdownStates } from "../../../src/ui/markdown.states";
import { Tag, Tagger } from "./tag";

function tagInline(parent: Element, id: string) {
  const nodes = [...parent.childNodes].filter((child) => child.nodeType !== Node.TEXT_NODE || child.textContent !== "");
  nodes.forEach((child, index) => {
    if (!(child instanceof HTMLElement)) return;
    if (child.matches("a")) child.dataset.testid = `${id}-link-${index}`;
    else if (child.matches("img")) child.dataset.testid = `${id}-image-${index}`;
    else tagInline(child, `${id}-${index}`);
  });
}

function tagDisclosure(details: HTMLDetailsElement, id: string) {
  const summary = details.querySelector(":scope > summary");
  if (summary) summary.setAttribute("data-testid", `${id}-summary`);
  const body = [...details.children].filter((child) => child !== summary);
  if (details.open) tagBlocks(body, id);
  else body.forEach((child) => {
    child.removeAttribute("data-testid");
    child.querySelectorAll("[data-testid]").forEach((part) => part.removeAttribute("data-testid"));
  });
}

function tagBlocks(blocks: Iterable<Element>, parentID: string) {
  [...blocks].forEach((block, index) => {
    if (!(block instanceof HTMLElement)) return;
    const id = `${parentID}-${index}`;
    if (block.matches('[data-streamdown="table-wrapper"]')) {
      const scroller = block.querySelector("table")?.parentElement;
      if (scroller) scroller.dataset.testid = id;
      block.querySelectorAll("tr").forEach((row, rowIndex) => {
        row.querySelectorAll(":scope > :is(th, td)").forEach((cell, columnIndex) => {
          if (!(cell instanceof HTMLElement)) return;
          cell.dataset.testid = `${id}-${rowIndex}-${columnIndex}`;
          tagInline(cell, cell.dataset.testid);
        });
      });
      return;
    }

    block.dataset.testid = id;
    if (block.matches(":is(ol, ul)")) {
      block.querySelectorAll(":scope > li").forEach((item, rowIndex) => {
        if (!(item instanceof HTMLElement)) return;
        const rowID = `${id}-${rowIndex}`;
        item.dataset.testid = rowID;
        const task = item.querySelector(":scope > input[type=checkbox]");
        if (task instanceof HTMLElement) task.dataset.testid = `${rowID}-task`;
        const nested = item.querySelector(":scope > :is(ul, ol)");
        if (nested instanceof HTMLElement) {
          nested.dataset.testid = `${rowID}-1`;
          nested.querySelectorAll(":scope > li").forEach((child, nestedIndex) => {
            if (child instanceof HTMLElement) child.dataset.testid = `${rowID}-1-${nestedIndex}`;
          });
        }
      });
    } else if (block instanceof HTMLDetailsElement) {
      tagDisclosure(block, id);
    } else if (block.matches('[data-streamdown="code-block"]')) {
      block.querySelector('[data-streamdown="code-block-header"] span')?.setAttribute("data-testid", `${id}-language`);
      block.querySelector('[data-streamdown="code-block-body"]')?.setAttribute("data-testid", `${id}-body`);
      block.querySelector("pre code")?.setAttribute("data-testid", `${id}-code`);
    } else if (block.matches("blockquote")) {
      tagBlocks(block.children, id);
    } else {
      tagInline(block, id);
    }
  });
}

export function MarkdownContentFixture() {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: 16 }}
      ref={(frame) => {
        if (!frame) return;
        const tagToggled = (event: Event) => {
          if (event.target instanceof HTMLDetailsElement && event.target.dataset.testid) {
            tagDisclosure(event.target, event.target.dataset.testid);
          }
        };
        frame.addEventListener("toggle", tagToggled, true);
        return () => frame.removeEventListener("toggle", tagToggled, true);
      }}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
      }}
    >
      {markdownColumns.map((column, index) => (
        <div key={index} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          {column.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}><MarkdownContent {...props} /></Tag>
            </div>
          ))}
        </div>
      ))}
      <Tagger apply={(root) => {
        for (const { id } of markdownStates) {
          const streamdown = root.querySelector(`[data-testid="${id}"] > div`);
          if (streamdown) tagBlocks(streamdown.children, id);
        }
      }} />
    </div>
  );
}
