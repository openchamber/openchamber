import { host, platform, signal, View } from "nsh";

import { setLocale } from "../../src/lib/i18n";
import { SubagentToolPartContent } from "../../src/ui/subagent-tool-part-content";
import { directory, subagentPart, subagentToolPartContentStates } from "../../src/ui/subagent-tool-part-content.states";
import { probe } from "../probe";

type State = typeof subagentToolPartContentStates[number];

function fixture(state: State) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (state.rtl) void setLocale("ar");
  const expanded = signal(state.expanded ?? false);
  return (
    <View testID="fixture" class="self-start" style={{ width: state.narrow ? 260 : 640, direction: state.rtl ? "rtl" : "ltr" }}>
      <SubagentToolPartContent
        testID={state.id}
        part={subagentPart(state)}
        currentDirectory={directory}
        childSessionID={state.child}
        backgroundPhase={state.phase}
        stoppedByUser={state.stopped}
        isMobile={state.narrow === true}
        isExpanded={expanded()}
        onToggle={(id: string) => { probe(`toggle:${id}`)(); expanded.set(!expanded()); }}
        stopSubagent={async (request) => {
          probe(`stop:${request.sessionID}:${request.directory}:${request.childSessionID}:${request.description}`)();
          if (state.failStop) throw new Error("Fixture stop failed");
        }}
      />
    </View>
  );
}

export function SubagentToolPartContentFixture() {
  return fixture(subagentToolPartContentStates[0]);
}

export const subagentToolPartContentVariants = subagentToolPartContentStates.slice(1).map((state) => (
  [`subagent-tool-part-content-${state.id}`, () => fixture(state)] as const
));
