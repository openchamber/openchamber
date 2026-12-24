import * as React from "react";
import type { ReactNode } from "react";

export function Tag({ id, last, children }: { id: string; last?: boolean; children: ReactNode }) {
  return (
    <span style={{ display: "contents" }} ref={(el) => (last ? el?.lastElementChild : el?.firstElementChild)?.setAttribute("data-testid", id)}>
      {children}
    </span>
  );
}

export function tagTextsWithoutRoom(root: HTMLElement) {
  for (const text of root.querySelectorAll<HTMLElement>(".truncate")) {
    const row = text.closest("[data-testid]");
    if (row && row !== text && text.clientWidth === 0) text.setAttribute("data-testid", `${row.getAttribute("data-testid")}-no-room`);
  }
}

export function Tagger({ apply }: { apply: (root: HTMLElement) => void }) {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      apply(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    let mounted = true;
    queueMicrotask(() => { if (mounted) run(); });
    return () => { mounted = false; observer.disconnect(); };
  }, [apply]);
  return null;
}
