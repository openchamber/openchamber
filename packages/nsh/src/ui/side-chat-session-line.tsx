import { Text, View } from "nsh";

import { shownEffortLabel } from "@/components/chat/mobileControlsUtils";
import { builtinAgentLabel } from "@/lib/agentLabel";
import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import { modelVariantNames } from "@/lib/modelVariants";
import { findCatalogModel, type Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { locale, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { HeaderPlaceMark } from "./header-place-mark";

export type SideChatSessionPlace = { openDirectory: string; projectLabel: string | null; branchLabel: string | null };

export type SideChatSessionLineProps = {
  sessionId: string;
  directory: string | null;
  liveSession?: Session | null;
  place?: SideChatSessionPlace;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function SideChatSessionLine(props: SideChatSessionLineProps) {
  const listed = select(useGlobalSessionsStore, (state) => state.entityById.get(props.sessionId));
  const providers = select(useConfigStore, (state) => state.providers);

  return () => {
    const session = props.liveSession ?? listed();
    const place = props.place ?? { openDirectory: props.directory ?? "", projectLabel: null, branchLabel: null };
    const { openDirectory, projectLabel, branchLabel } = place;
    const agent = session?.agent ? (locale() !== "en" && builtinAgentLabel(session.agent, (key) => translate(key))) || session.agent : null;
    const provider = providers().find((entry) => entry.id === session?.model?.providerID);
    const modelId = session?.model?.id;
    const modelName = modelId ? getProviderModelDisplayName(provider, modelId) || null : null;
    const hasLevels = Boolean(modelId) && modelVariantNames(findCatalogModel(provider?.models, modelId ?? "")).length > 0;
    const effort = modelName && hasLevels ? shownEffortLabel(session?.model?.variant) : null;
    const tail = [agent, modelName].filter((entry): entry is string => Boolean(entry));
    if (!projectLabel && !branchLabel && tail.length === 0) return null;

    return (
      <View testID={props.testID} class="h-7 shrink-0 flex-row items-center gap-1.5 px-3 text-[12px] leading-[17px] text-muted-foreground select-none">
        {projectLabel ? (
          <Text testID={part(props.testID, "project")} class="max-w-full shrink-0 truncate">
            {projectLabel}
          </Text>
        ) : null}
        <View class="min-w-0 shrink flex-row items-center gap-1.5">
          <HeaderPlaceMark directory={openDirectory || null} branch={branchLabel} draft={false} />
        </View>
        {tail.length > 0 ? (
          <Text testID={part(props.testID, "tail")} class="min-w-0 grow truncate">
            {tail.map((entry, index) => (
              <>
                {index > 0 || projectLabel || branchLabel ? <Text>{index > 0 ? " · " : "· "}</Text> : null}
                {entry}
              </>
            ))}
            {effort ? <Text class="opacity-60">{` / ${effort}`}</Text> : null}
          </Text>
        ) : null}
      </View>
    );
  };
}
