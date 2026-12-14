import { ReferenceComments } from "@/components/references/ReferenceComments";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { REFERENCE_NOW, referenceCommentsStates } from "../../../src/ui/reference-comments.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = async () => true;

function tag(root: HTMLElement) {
  for (const state of referenceCommentsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const list = frame?.firstElementChild;
    if (!list) continue;
    list.setAttribute("data-testid", state.id);
    [...list.children].forEach((row, index) => {
      const entry = state.entries[index];
      if (!entry) return;
      const id = `${state.id}-${entry.key}`;
      row.setAttribute("data-testid", id);
      const children = [...row.children].filter((child) => !child.classList.contains("w-px"));
      children[0]?.setAttribute("data-testid", `${id}-avatar`);
      children[1]?.setAttribute("data-testid", `${id}-meta`);
      if (entry.kind === "reference") row.querySelector("a")?.setAttribute("data-testid", `${id}-chip`);
      if (entry.kind === "commits") {
        row.querySelectorAll("ul > li").forEach((commit, at) => commit.setAttribute("data-testid", `${id}-commit-${at}`));
      }
      if (entry.kind === "comment") {
        const meta = children[1];
        const rowActions = meta?.querySelector(":scope > span.ms-auto");
        rowActions?.querySelector("button[aria-label]")?.setAttribute("data-testid", `${id}-menu-trigger`);
        rowActions?.querySelector("button:not([aria-label])")?.setAttribute("data-testid", `${id}-attach`);
      }
      if (entry.kind === "comment" && entry.thread) {
        const thread = entry.thread;
        row.querySelector(":scope > ul")?.setAttribute("data-testid", `${id}-thread-replies`);
        const show = row.querySelector('button[aria-expanded="false"]');
        show?.setAttribute("data-testid", `${id}-thread-show`);
        const editor = row.querySelector(":scope > div.mt-2.flex-col");
        editor?.setAttribute("data-testid", `${id}-thread-reply-editor`);
        const actionRow = row.querySelector(":scope > div.mt-1.flex-wrap");
        actionRow?.setAttribute("data-testid", `${id}-thread-actions`);
        const names: string[] = [];
        if (state.actions && thread.canReply && !editor) names.push("reply");
        if (state.actions && thread.canResolve) names.push("resolve");
        if (state.actions && entry.answer?.canChange) names.push("answer");
        if (thread.resolved) names.push("collapse");
        [...(actionRow?.querySelectorAll("button") ?? [])].forEach((button, at) => {
          const name = names[at];
          if (name) button.setAttribute("data-testid", `${id}-thread-${name}`);
        });
      }
    });
  }
}

export function ReferenceCommentsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {referenceCommentsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <ReferenceComments
                entries={state.entries}
                now={REFERENCE_NOW}
                onAttachComment={state.actions ? () => undefined : undefined}
                threadActions={state.actions ? { reply: noop, setResolved: noop, setAnswer: noop } : undefined}
                commentActions={state.actions ? { draftScope: state.id, update: async () => undefined, remove: async () => undefined } : undefined}
              />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
