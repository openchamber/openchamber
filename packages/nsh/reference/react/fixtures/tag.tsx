import * as React from "react";
import type { ReactNode } from "react";

/** Puts `data-testid` on the first element its child renders, for components that pass no props through. */
export function Tag({ id, last, children }: { id: string; last?: boolean; children: ReactNode }) {
  return (
    <span style={{ display: "contents" }} ref={(el) => (last ? el?.lastElementChild : el?.firstElementChild)?.setAttribute("data-testid", id)}>
      {children}
    </span>
  );
}

/** Runs `apply` on `#fixture` now and after every change under it, to tag elements a component renders late or without props. */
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
    run();
    return () => observer.disconnect();
  }, [apply]);
  return null;
}
