import { host, platform, View } from "nsh";

import { t } from "../../src/lib/i18n";
import ar from "../../src/lib/i18n/catalogs/ar.json";
import { ComposerStatusStrip } from "../../src/ui/composer-status-strip";
import { composerStatusStripStates } from "../../src/ui/composer-status-strip.states";
import { PauseClock } from "../../src/ui/pause-clock";
import { probe } from "../probe";

export function ComposerStatusStripFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const states = composerStatusStripStates({
    agent: t("chat.chatInput.agentStatus.nextMessage", { agent: "Build" }),
    queued: t("spaces.draft.queued"),
    creating: t("chat.draft.creatingSession"),
    worktree: t("chat.worktreeSetup.running"),
    unavailable: t("chat.chatInput.machines.unavailable", { machine: "Studio Workstation" }),
    rtl: ar["spaces.draft.queued"],
  });

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <PauseClock paused>
        {states.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <ComposerStatusStrip testID={id} {...props} />
          </View>
        ))}
      </PauseClock>
    </View>
  );
}
