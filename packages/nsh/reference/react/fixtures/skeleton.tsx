import { Skeleton } from "@/components/ui/skeleton";

import { skeletonStates } from "../../../src/ui/skeleton.states";

export function SkeletonFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      {skeletonStates.map((state) => (
        <Skeleton key={state.id} data-testid={state.id} className={state.class} />
      ))}
    </div>
  );
}
