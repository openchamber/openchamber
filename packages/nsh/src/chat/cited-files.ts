import { effect, signal } from "nsh";
import type { Accessor, ViewRef } from "nsh";
import type { PartShell } from "openchamber-native";

import { attachmentBasename } from "@/lib/attachmentIdentity";

import type { FileChips } from "./prompt-link-chips";

const keyOf = (filename: string) => attachmentBasename(filename).trim().toLowerCase();

export function createCitedFiles(files: Accessor<readonly PartShell[]>, clipped: () => boolean, width: Accessor<number>, textBox: () => ViewRef | undefined) {
  const fileChips = signal<readonly { name: string; node: ViewRef }[]>([]);
  const chippedFiles: FileChips = {
    add: (filename, node) => {
      const entry = { name: keyOf(filename), node };
      fileChips.update((shown) => [...shown, entry]);
      return () => fileChips.update((shown) => shown.filter((item) => item !== entry));
    },
  };
  const cited = signal<ReadonlySet<string>>(new Set());
  effect(() => {
    const chips = fileChips();
    if (!clipped()) {
      cited.set(new Set(chips.map(({ name }) => name)));
      return;
    }
    width();
    let current = true;
    void Promise.all([textBox()?.measure(), ...chips.map(({ node }) => node.measure())]).then(([box, ...places]) => {
      if (!current || !box) return;
      const end = box.pagePosition.y + box.bounds.size.height + 1;
      cited.set(new Set(chips.flatMap(({ name }, at) => {
        const place = places[at];
        return place && place.pagePosition.y + place.bounds.size.height <= end ? [name] : [];
      })));
    }).catch(() => undefined);
    return () => {
      current = false;
    };
  });
  const tiles = () => files().filter((file, at, all) => {
    const name = file.target === undefined || file.target === null ? undefined : keyOf(file.target);
    return name === undefined || (file.mime ?? "").startsWith("image/") || !cited().has(name)
      || all.findIndex((other) => keyOf(other.target ?? "") === name) !== at;
  });
  return { chippedFiles, tiles };
}
