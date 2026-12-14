import { computed, effect, keymap } from "nsh";

import type { AssistantStatusSnapshot } from "@/hooks/useAssistantStatus";
import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import { useConfigStore } from "@/stores/useConfigStore";

import { StatusRow } from "./status-row";

type Working = Pick<AssistantStatusSnapshot["working"],
  "isWorking" | "status" | "isGenericStatus" | "isWaitingForPermission" | "abortActive" | "retryInfo" | "canBackground"
>;

export type StatusRowContainerProps = {
  activeModel?: AssistantStatusSnapshot["activeModel"];
  working?: Working;
  backgroundWork?: () => void;
  registerBackgroundSessionWork?: (handler: () => false | void) => () => void;
  testID?: string;
};

export function StatusRowContainer(props: StatusRowContainerProps) {
  const agentName = computed(() => useConfigStore((state) => state.currentAgentName));
  const modelName = computed(() => {
    const model = props.activeModel;
    if (!model) return null;
    return useConfigStore(({ providers }) => {
      const provider = providers.find(({ id }) => id === model.providerId);
      return getProviderModelDisplayName(provider, model.modelId) || null;
    });
  });

  const canBackground = () => props.working?.canBackground === true && props.backgroundWork !== undefined;
  const background = () => {
    if (!canBackground()) return false;
    props.backgroundWork?.();
  };

  effect(() => {
    if (props.registerBackgroundSessionWork) return props.registerBackgroundSessionWork(background);
    if (canBackground()) return keymap.bind("mod+shift+b", background, { when: "always" });
  });

  return (
    <StatusRow
      testID={props.testID}
      isWorking={props.working?.isWorking ?? false}
      status={props.working?.status ?? null}
      isGenericStatus={props.working?.isGenericStatus ?? true}
      isWaitingForPermission={props.working?.isWaitingForPermission ?? false}
      abortActive={props.working?.abortActive ?? false}
      retryInfo={props.working?.retryInfo ?? null}
      agentName={agentName()}
      modelName={modelName()}
      providerId={props.activeModel?.providerId ?? null}
      onBackground={canBackground() ? background : undefined}
    />
  );
}
