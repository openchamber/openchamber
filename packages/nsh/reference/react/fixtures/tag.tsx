import type { ReactNode } from "react";

/** Puts `data-testid` on the first element its child renders, for components that pass no props through. */
export function Tag({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span style={{ display: "contents" }} ref={(el) => el?.firstElementChild?.setAttribute("data-testid", id)}>
      {children}
    </span>
  );
}
