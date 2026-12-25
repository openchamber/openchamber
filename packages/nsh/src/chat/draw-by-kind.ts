import { computed, untracked } from "nsh";
import type { Accessor } from "nsh";

import { whileShown } from "../ui/live-props";
import type { Row } from "./rows";

type As = <T extends Row, Drawn>(match: (row: Row) => T | null, draw: (row: Accessor<T>) => Drawn) => Drawn | null;

export function drawByKind<Drawn>(row: () => Row, pick: (as: As) => Drawn): () => Drawn {
  const kind = computed(() => row().kind);
  const as: As = (match, draw) => {
    const now = match(row());
    return now && draw(whileShown(now, () => match(row())));
  };
  return () => {
    kind();
    return untracked(() => pick(as));
  };
}
