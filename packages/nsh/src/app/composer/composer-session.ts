import { cleanup, signal, type Accessor } from "nsh";

import { sessions as listed } from "../../sources/desktop-data";
import { memo } from "../../state/bind";
import { sessionRecord, subscribeSessionRecords } from "../../state/session-records";
import { shallow } from "../../state/zustand-shallow";
import type { SessionRecordChoice } from "./composer-choices";

type ComposerSession = SessionRecordChoice & { parentId: string | null };

export function createComposerSession(sessionId: () => string | null | undefined): Accessor<ComposerSession | null> {
  const recordChanges = signal(0);
  cleanup(subscribeSessionRecords(() => recordChanges.update((count) => count + 1)));
  return memo(() => {
    const id = sessionId();
    if (!id) return null;
    const row = listed().items.find((item) => item.id === id);
    if (row) return { agent: row.agent ?? null, model: row.model ?? null, variant: row.variant ?? null, parentId: row.parentId ?? null };
    recordChanges();
    const held = sessionRecord(id);
    if (!held) return null;
    return {
      agent: held.agent ?? null,
      model: held.model ? `${held.model.providerID}/${held.model.id}` : null,
      variant: held.model?.variant ?? null,
      parentId: held.parentID ?? null,
    };
  }, shallow);
}
