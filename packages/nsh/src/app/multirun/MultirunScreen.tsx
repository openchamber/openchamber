import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { RunOverview } from "../../ui/run-overview";
import type { MultirunModules } from "./modules";
import { realMultirunModules } from "./real-modules";
import { useRunOverviewData } from "./run-overview-data";

export type { MultirunModules } from "./modules";

export type MultirunScreenProps = {
  modules?: MultirunModules;
  testID?: string;
};

export function MultirunScreen(props: MultirunScreenProps) {
  const modules = props.modules ?? realMultirunModules;
  useHook(() => modules.RunAutoFusion());
  const runKey = select(useUIStore, (state) => state.runOverviewKey);
  const data = useHook(() => useRunOverviewData(runKey(), modules));
  return <RunOverview testID={props.testID} data={() => data()} />;
}
