import type { ReactNode } from "react";

/** Puts `data-testid` on the first element its child renders, for components that pass no props through. */
export function Tag({ id, last, children }: { id: string; last?: boolean; children: ReactNode }) {
  return (
    <span style={{ display: "contents" }} ref={(el) => (last ? el?.lastElementChild : el?.firstElementChild)?.setAttribute("data-testid", id)}>
      {children}
    </span>
  );
}
