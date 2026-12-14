import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { WorktreeBranchDisplay } from "@/components/views/git/WorktreeBranchDisplay";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { worktreeBranchDisplayLocale, worktreeBranchDisplayStates } from "../../../src/ui/worktree-branch-display.states";

function tagRows(root: HTMLElement) {
  for (const { id } of worktreeBranchDisplayStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!row) continue;

    row.setAttribute("data-testid", id);
    const input = row.querySelector("input");
    if (input) {
      input.setAttribute("data-testid", `${id}-input`);
      row.querySelector('button[type="submit"]')?.setAttribute("data-testid", `${id}-save`);
      row.querySelector('button[type="button"]')?.setAttribute("data-testid", `${id}-cancel`);
      const saveIcon = row.querySelector('button[type="submit"] svg');
      if (saveIcon?.classList.contains("animate-spin")) saveIcon.setAttribute("data-testid", `${id}-saving-icon`);
      else saveIcon?.removeAttribute("data-testid");
    } else {
      row.querySelector("button")?.setAttribute("data-testid", `${id}-edit`);
    }
  }
}

function TagFixture() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tag = () => {
      tagRows(root);
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="tooltip-trigger"][data-popup-open] > button[data-testid]')];
      for (const popup of document.querySelectorAll('[data-slot="tooltip-content"]:not([data-ending-style])')) {
        const button = buttons.find((item) => item.getAttribute("aria-label") === popup.textContent);
        if (button) popup.setAttribute("data-testid", `${button.dataset.testid}-tooltip`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ["class", "data-popup-open"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

function BranchRow({ state }: { state: (typeof worktreeBranchDisplayStates)[number] }) {
  const { id, width, direction, props, editing, rename } = state;
  const frame = useRef<HTMLDivElement>(null);
  const [currentBranch, setCurrentBranch] = useState(props.currentBranch);

  useLayoutEffect(() => {
    if (editing) frame.current?.querySelector("button")?.click();
  }, [editing]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <WorktreeBranchDisplay
        {...props}
        currentBranch={currentBranch}
        onRename={rename ? async (_oldName, newName) => {
          if (rename === "pending") await new Promise<void>(() => undefined);
          setCurrentBranch(newName);
        } : undefined}
      />
    </div>
  );
}

export function WorktreeBranchDisplayFixture() {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => {
    if (locale !== worktreeBranchDisplayLocale) void useI18nStore.getState().setLocale(worktreeBranchDisplayLocale);
  }, [locale]);

  return (
    <I18nProvider>
      {locale === worktreeBranchDisplayLocale ? (
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {worktreeBranchDisplayStates.map((state) => <BranchRow key={state.id} state={state} />)}
          <TagFixture />
        </div>
      ) : null}
    </I18nProvider>
  );
}
