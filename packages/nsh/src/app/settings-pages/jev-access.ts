import { computed } from "nsh";

import { openClassificationProviders, useClassifierSourceName } from "@/components/sections/classification/classifierSources";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { JevAccessNoteProps } from "../../ui/jev-access-note";

export function jevAccessHost() {
  const jevAvailable = select(useRoutingStore, (state) => state.jevAvailable);
  const effective = select(useRoutingStore, (state) => state.classifier?.effective ?? null);
  const sourceName = useHook(() => useClassifierSourceName(effective()));
  const enterpriseMode = computed(() => useEnterpriseMode());
  return computed((): Omit<JevAccessNoteProps, "available"> => ({
    jevAvailable: jevAvailable(),
    enterpriseMode: enterpriseMode(),
    sourceName: sourceName(),
    openClassificationProviders,
  }));
}
