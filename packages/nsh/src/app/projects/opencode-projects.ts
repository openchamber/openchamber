import { cleanup, signal, type Accessor } from "nsh";
import { Workspace } from "openchamber-native";
import type { OpencodeProjects } from "openchamber-native";

import { memo } from "../../state/bind";

const NONE: OpencodeProjects["items"] = [];

export function opencodeProjects(): Accessor<OpencodeProjects["items"]> {
  const source = signal<{ read: Accessor<OpencodeProjects> } | null>(null);
  let active = true;
  cleanup(() => { active = false; });
  void Workspace.opencodeProjects().then((read) => { if (active) source.set({ read }); }).catch(() => undefined);
  return memo(() => {
    const listed = source()?.read();
    return listed?.loaded ? listed.items : NONE;
  });
}
