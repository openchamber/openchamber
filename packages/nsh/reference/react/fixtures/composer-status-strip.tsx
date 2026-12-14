import { ComposerStatusStrip } from "@/components/chat/ComposerStatusStrip";
import { PauseClock } from "@/components/ui/pause-clock";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";

import { composerStatusStripStates } from "../../../src/ui/composer-status-strip.states";
import { Tag, Tagger } from "./tag";

function StatusFrames() {
  const { t } = useI18n();
  const states = composerStatusStripStates({
    agent: t("chat.chatInput.agentStatus.nextMessage", { agent: "Build" }),
    queued: t("spaces.draft.queued"),
    creating: t("chat.draft.creatingSession"),
    worktree: t("chat.worktreeSetup.running"),
    unavailable: t("chat.chatInput.machines.unavailable", { machine: "Studio Workstation" }),
    rtl: ar["spaces.draft.queued"],
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {states.map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <Tag id={id}>
            <ComposerStatusStrip {...props} />
          </Tag>
        </div>
      ))}
      <Tagger apply={(root) => {
        for (const { id } of states) {
          const strip = root.querySelector(`[data-testid="${id}"]`);
          strip?.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-spinner`);
          strip?.querySelector("svg.remixicon")?.setAttribute("data-testid", `${id}-icon`);
        }
      }} />
    </div>
  );
}

export function ComposerStatusStripFixture() {
  return (
    <I18nProvider>
      <PauseClock paused>
        <StatusFrames />
      </PauseClock>
    </I18nProvider>
  );
}
