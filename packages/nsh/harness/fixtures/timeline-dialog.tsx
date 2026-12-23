import { host, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { TimelineDialog } from "../../src/ui/timeline-dialog";
import {
  timelineDialogState, timelineEarlierMessages, timelineFixtureDirectory, timelineFixtureHeight,
  timelineFixturePrompt, timelineFixtureSession,
} from "../../src/ui/timeline-dialog.states";
import { probe } from "../probe";

export function TimelineDialogFixture() {
  const state = timelineDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const open = signal(state.props.open);
  const messages = signal(state.messages);
  const loaded = signal(false);
  const recordRead = probe("prompts");
  const recordRetain = probe("retain");
  const recordRelease = probe("release");
  const recordLoad = probe("load");
  const recordPrevious = probe("previous");
  const recordLatest = probe("latest");
  const recordClose = probe("close");
  const recordOpen = probe("open");
  const recordStage = probe("stage");
  const close = (next: boolean) => {
    (next ? recordOpen : recordClose)();
    open.set(next);
  };
  const act = async (action: string, id: string) => {
    probe(`${action}:${id}`)();
    if (state.actionResult === "pending") await new Promise<never>(() => {});
    if (state.actionResult === "failure") throw new Error(action);
  };
  if (state.locale !== "en") void showLocale(state.locale);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground"
      style={{ direction: state.direction, width: state.width, height: timelineFixtureHeight }}>
      {!open() ? (
        <View class="p-4 items-start gap-2">
          <Button testID={`${state.id}-trigger`} label={t("chat.timeline.title")} variant="outline" onPress={() => close(true)} />
          <Button testID={`${state.id}-stage`} label={t("chat.history.loadOlder")} variant="outline"
            onPress={() => { recordStage(); messages.set([...timelineEarlierMessages, ...state.messages]); }} />
        </View>
      ) : null}
      {locale() === state.locale ? (
        <TimelineDialog
          testID={state.id}
          open={open()}
          onOpenChange={close}
          sessionSelection={{ sessionId: state.noSession ? null : timelineFixtureSession, directory: timelineFixtureDirectory }}
          prompts={() => messages().map((message) => {
            recordRead();
            return timelineFixturePrompt(message);
          })}
          retainSessionHistory={() => { recordRetain(); return recordRelease; }}
          deviceInfo={state.props.deviceInfo}
          canLoadEarlier={state.props.canLoadEarlier && !loaded()}
          isLoadingEarlier={state.props.isLoadingEarlier}
          onLoadEarlier={() => {
            recordLoad();
            messages.set([...timelineEarlierMessages, ...state.messages]);
            loaded.set(true);
          }}
          onScrollToMessage={async (messageId) => {
            probe(`navigate:${messageId}`)();
            return !state.navigationFails;
          }}
          onScrollByTurnOffset={(offset) => { if (offset === -1) recordPrevious(); }}
          onResumeToLatest={recordLatest}
          revertToMessage={async (_, id) => { await act("revert", id); return true; }}
          forkFromMessage={(_, id) => act("fork", id)}
        />
      ) : null}
    </View>
  );
}
