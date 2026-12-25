import { computed, untracked, View } from "nsh";

import type { AgentStatus } from "@/lib/agentStatus";

import { memo } from "../state/bind";
import { BackgroundWorkButton } from "./background-work-button";
import { WorkingPlaceholder } from "./working-placeholder";

export type StatusRowProps = {
  isWorking?: boolean;
  status?: AgentStatus | null;
  isGenericStatus?: boolean;
  isWaitingForPermission?: boolean;
  abortActive?: boolean;
  retryInfo?: { attempt?: number; next?: number; resetsAt?: number } | null;
  agentName?: string;
  modelName?: string | null;
  providerId?: string | null;
  onBackground?: () => void;
  sessionId?: string | null;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function StatusRow(props: StatusRowProps) {
  const sessionKey = computed(() => props.sessionId ?? "no-session");
  const isWorking = memo(() => props.isWorking === true);
  const aborting = memo(() => props.abortActive === true);
  const canBackground = memo(() => props.onBackground !== undefined);
  const pillAlone = memo(() => aborting() || (!props.retryInfo && !props.isWaitingForPermission && !props.status));

  const placeholder = () => {
    if (aborting()) return null;
    sessionKey();
    return untracked(() => (
      <WorkingPlaceholder
        testID={part(props.testID, "placeholder")}
        isWorking={props.isWorking ?? false}
        status={props.status ?? null}
        isGenericStatus={props.isGenericStatus}
        isWaitingForPermission={props.isWaitingForPermission}
        retryInfo={props.retryInfo}
        agentName={props.agentName}
        modelName={props.modelName}
        providerId={props.providerId}
      />
    ));
  };

  return () => {
    if (!isWorking()) return null;
    return (
      <View testID={props.testID} class={pillAlone() ? "items-start pt-1" : "items-start"}>
        <View
          testID={part(props.testID, "pill")}
          class="h-7 max-w-full flex-row items-center gap-2 whitespace-nowrap rounded-full bg-oc-surface-floating text-surface-elevated-foreground ps-1.5 pe-2"
        >
          <View class="min-w-0 shrink flex-row items-center gap-2 overflow-hidden">{placeholder}</View>
          {() => canBackground() ? (
            <BackgroundWorkButton testID={part(props.testID, "background")} onClick={() => props.onBackground?.()} className="-me-1.5 h-6 w-6" />
          ) : null}
        </View>
      </View>
    );
  };
}
