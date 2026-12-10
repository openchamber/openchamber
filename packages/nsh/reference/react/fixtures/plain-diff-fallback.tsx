import { PlainDiffFallback } from "@/components/chat/message/parts/PlainDiffFallback";
import { ToolScrollableSection } from "@/components/chat/message/parts/toolRow/ToolScrollableSection";

import {
  PLAIN_DIFF_FALLBACK_WIDTH,
  plainDiffFallbackStates,
} from "../../../src/ui/plain-diff-fallback.states";
import { Tagger } from "./tag";

function tagPreviews(root: HTMLElement) {
  for (const { id, scroll } of plainDiffFallbackStates) {
    const cell = root.querySelector(`[data-state-id="${id}"]`);
    const pre = cell?.querySelector("pre");
    const text = pre?.firstChild;
    if (!pre || !(text instanceof Text)) continue;

    pre.dataset.testid = id;
    const scroller = cell?.querySelector<HTMLElement>("[data-scrollable]");
    if (scroller) {
      scroller.dataset.testid = `${id}-scroller`;
      scroller.scrollTop = scroll === "end" ? scroller.scrollHeight : (scroll ?? 0);
    }

    const viewport = scroller?.getBoundingClientRect();
    const range = document.createRange();
    const fragments = document.createDocumentFragment();
    let offset = 0;
    let unmeasured: HTMLSpanElement | undefined;

    // Annotate the rendered text in place, keeping every newline and the browser's own wrapping.
    // Unboxed text outside the captured viewport stays scrollable without entering the unit dump.
    for (const [index, line] of text.data.split(/(?<=\n)/).entries()) {
      range.setStart(text, offset);
      offset += line.length;
      range.setEnd(text, offset);
      const bounds = viewport && range.getBoundingClientRect();
      if (viewport && bounds && (bounds.bottom <= viewport.top || bounds.top >= viewport.bottom)) {
        if (!unmeasured) {
          unmeasured = document.createElement("span");
          unmeasured.style.display = "contents";
          fragments.append(unmeasured);
        }
        unmeasured.append(line);
        continue;
      }

      unmeasured = undefined;
      const fragment = document.createElement("span");
      fragment.dataset.testid = `${id}-line-${index + 1}`;
      fragment.textContent = line;
      fragments.append(fragment);
    }

    text.replaceWith(fragments);
    if (scroller) {
      scroller.scrollTop = scroll === "end" ? scroller.scrollHeight : (scroll ?? 0);
    }
  }
}

export function PlainDiffFallbackFixture() {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: 16 }}>
      {plainDiffFallbackStates.map(({ id, diff, scroll }) => {
        const preview = <PlainDiffFallback diff={diff} />;
        return (
          <div key={id} data-state-id={id} style={{ width: PLAIN_DIFF_FALLBACK_WIDTH }}>
            {scroll === undefined ? preview : <ToolScrollableSection>{preview}</ToolScrollableSection>}
          </div>
        );
      })}
      <Tagger apply={tagPreviews} />
    </div>
  );
}
