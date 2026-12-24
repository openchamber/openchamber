import { cleanup, host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { WorkingPlaceholder } from "../../src/ui/working-placeholder";
import type { WorkingPlaceholderProps } from "../../src/ui/working-placeholder";
import { customIcon, customProvider, fixtureLocale, thinking, thinkingSeed, workingPlaceholderStates } from "../../src/ui/working-placeholder.states";
import { probe } from "../probe";

const thinkingPhrases = new Map([[thinkingSeed, "démêle ses pensées"]]);

function TimedPlaceholder() {
  const active = { isWorking: true, status: thinking };
  const props = signal<WorkingPlaceholderProps>(active);
  const read = { key: "chat.agentStatus.read" } as const;
  const updates: Array<[number, WorkingPlaceholderProps]> = [
    [100, { ...active, status: { key: "chat.agentStatus.composing" } }],
    [200, { ...active, isWaitingForPermission: true }],
    [1300, { ...active, isGenericStatus: true }],
    [1400, { ...active, status: read }],
    [1500, { ...active, retryInfo: { next: 2000, attempt: 2 } }],
    [3900, { ...active, status: null }],
    [4000, { ...active, isWorking: false }],
    [4100, { ...active, isGenericStatus: true }],
  ];
  const timers = updates.map(([delay, next]) => setTimeout(() => props.set(next), delay));
  cleanup(() => timers.forEach(clearTimeout));
  return (
    <View class="h-6 w-80">
      <WorkingPlaceholder
        isWorking={props().isWorking}
        status={props().status}
        isGenericStatus={props().isGenericStatus}
        isWaitingForPermission={props().isWaitingForPermission}
        retryInfo={props().retryInfo}
        testID="working-placeholder-timed"
      />
    </View>
  );
}

export function WorkingPlaceholderFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.timed) return <TimedPlaceholder />;
  if (host.params.remote) {
    return (
      <View class="h-6 w-80">
        <WorkingPlaceholder isWorking status={thinking} providerId={customProvider} testID="working-placeholder-remote" />
      </View>
    );
  }
  useUIStore.setState((state) => ({ customProviderIcons: { ...state.customProviderIcons, [customProvider]: customIcon } }));
  void showLocale(fixtureLocale);
  return (
    <If when={locale() === fixtureLocale}>
      <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
        {workingPlaceholderStates.map(({ id, width, height, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, height, direction }}>
            <WorkingPlaceholder
              testID={id}
              thinkingPhrases={thinkingPhrases}
              {...props}
            />
          </View>
        ))}
      </View>
    </If>
  );
}
