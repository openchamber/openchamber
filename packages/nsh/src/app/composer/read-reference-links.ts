import type { ComposerReference } from "@/components/chat/composer/composerReferences";

import { getRuntimeKey } from "../../state/runtime-switch";

const byRuntime = new Map<string, Map<string, ComposerReference>>();
const NONE: ReadonlyMap<string, ComposerReference> = new Map();

export const readReferenceLinks = {
  all: (runtimeKey = getRuntimeKey()): ReadonlyMap<string, ComposerReference> => byRuntime.get(runtimeKey) ?? NONE,
  set(link: string, reference: ComposerReference | null, runtimeKey = getRuntimeKey()) {
    const links = byRuntime.get(runtimeKey) ?? new Map<string, ComposerReference>();
    if (reference) links.set(link, reference);
    else links.delete(link);
    byRuntime.set(runtimeKey, links);
  },
};
