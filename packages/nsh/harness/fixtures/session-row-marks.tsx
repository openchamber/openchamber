import { host, platform, signal, View } from "nsh";
import type { ViewRef } from "nsh";
import { t as catalogText } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { DoneHintMark, FolderGoneMark, HubOwnedMark, PendingRequestBadges, PinnedMark, SessionActionSpinner, SessionGoalMark } from "../../src/ui/session-row-marks";
import { sessionRowMarksFrame as frame, sessionRowMarksStates } from "../../src/ui/session-row-marks.states";
import type { SessionRowMarksState } from "../../src/ui/session-row-marks.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

function Marks({ state }: { state: SessionRowMarksState }) {
  const id = state.id;
  const probeRow = probe(`${id}-row`);
  const opened = signal<string | null>(null);
  let row: ViewRef | undefined;
  const openRequest = (kind: "permission" | "form", target: ViewRef) => {
    probe(`${id}-open-${kind}`)();
    void Promise.all([target.measure(), row?.measure()]).then(([anchor, container]) => {
      const offset = state.mark === "pending" && state.hasPermission && kind === "form" ? 12 + frame.gap : 0;
      if (anchor?.bounds.size.width === 12 && anchor.bounds.size.height === 12 && container &&
        anchor.pagePosition.x - container.pagePosition.x === offset) opened.set(kind);
    });
  };
  const mark = () => {
    switch (state.mark) {
      case "goal": return <SessionGoalMark testID={id} goal={state.goal} />;
      case "pinned": return <PinnedMark testID={id} />;
      case "folder": {
        const label = state.presence !== "missing" ? undefined : state.translated
          ? catalogText("sessions.folderGone.mark", { locale: "ar" })
          : state.directory?.startsWith("/nodes/")
            ? t("sessions.folderGone.markOnMachine", { machine: state.machine ?? t("sessions.sidebar.group.machine") })
            : t("sessions.folderGone.mark");
        return <FolderGoneMark testID={id} directory={state.directory} folderGoneLabel={label} />;
      }
      case "hub": return <HubOwnedMark testID={id} hub={state.hub} />;
      case "spinner": return <SessionActionSpinner testID={id} aiRenaming={state.aiRenaming} />;
      case "done": return <DoneHintMark testID={id} className={state.className} />;
      case "pending": return (
        <PendingRequestBadges
          testID={id}
          hasPermission={state.hasPermission}
          hasForm={state.hasForm}
          onOpen={state.actionable ? openRequest : undefined}
        />
      );
    }
  };
  return (
    <View
      ref={(node) => { row = node; }}
      testID={`${id}-frame`}
      class="relative flex-row items-center"
      style={{ height: frame.height, width: state.width, direction: state.direction, gap: frame.gap }}
      focusable={false}
      onPress={state.mark === "pending" ? () => { probeRow(); opened.set("row"); } : undefined}
    >
      {mark()}
      {opened() && (
        <View
          testID={`${id}-opened-${opened()}`}
          class="absolute end-0 size-1 bg-status-success"
          style={{ top: (frame.height - 4) / 2 }}
        />
      )}
    </View>
  );
}

export function SessionRowMarksFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void loadEngineLocale("ar");
  return (
    <View
      testID="fixture"
      class="self-start items-start bg-background text-foreground antialiased"
      style={{ gap: frame.rowGap, paddingHorizontal: frame.paddingInline, paddingVertical: frame.paddingBlock }}
    >
      {sessionRowMarksStates.map((state) => <Marks state={state} />)}
    </View>
  );
}
