import { cleanup, host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { AskOtherModelsDialog } from "../../src/ui/ask-other-models-dialog";
import type { AskOtherModelsDialogProps } from "../../src/ui/ask-other-models-dialog";
import { askProviders, askSession, askState, exampleModels, FIRST_TURN_ID, RUN_KEY } from "../../src/ui/ask-other-models-dialog.states";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function promptFor(prompt: ReturnType<typeof askState>["prompt"]): AskOtherModelsDialogProps["firstPrompt"] {
  switch (prompt) {
    case "first": return { messageId: FIRST_TURN_ID };
    case "later": return { messageId: "msg_ask_earlier" };
    case "missing": return null;
    case "unavailable": return { error: new Error("History unavailable") };
    case "checking": return undefined;
  }
}

export function AskOtherModelsDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = askState(String(host.params.unit));
  const open = signal(state.open);
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((loaded) => ready.set(loaded));

  cleanup(useUIStore.subscribe((next, previous) => {
    if (next.runOverviewKey && next.runOverviewKey !== previous.runOverviewKey) {
      probe(`${state.id}:overview:${next.runOverviewKey}`)();
    }
  }));

  const setOpen = (next: boolean) => {
    probe(`${state.id}:open:${next}`)();
    open.set(next);
  };
  const start: NonNullable<AskOtherModelsDialogProps["askOtherModels"]> = async ({ session, turnUserMessageId, models }) => {
    probe(`${state.id}:start`)();
    const requested = models.map(({ providerID, modelID, variant }) => `${providerID}/${modelID}/${variant ?? "default"}`).join(",");
    probe(`${state.id}:request:${session.id}:${session.directory}:${turnUserMessageId}:${requested}`)();
    switch (state.launch) {
      case "pending": return new Promise(() => {});
      case "error": throw new Error("Launch unavailable");
      case "later": throw Object.assign(new Error("Only the first answer can be compared"), { name: "NotFirstTurnError" });
      case "partial": return { runKey: RUN_KEY, failedCount: models.length };
      case "success": return { runKey: RUN_KEY, failedCount: 0 };
    }
  };
  const firstPrompt = promptFor(state.prompt);

  return (
    <View testID="fixture" class="w-full flex-1 bg-background text-foreground" style={{ direction: state.direction }}>
      {ready() ? (
        <>
          <View class="items-start p-4" accessibilityElementsHidden={open()}>
            <Button testID={`${state.id}-open`} label={t("multirun.ask.title")} onPress={() => setOpen(true)} />
          </View>
          <AskOtherModelsDialog
            testID={state.id}
            open={open()}
            session={state.launch === "error" ? { ...askSession, model: undefined } : askSession}
            turnUserMessageId={FIRST_TURN_ID}
            onOpenChange={setOpen}
            firstPrompt={firstPrompt}
            askOtherModels={start}
            initialModels={exampleModels(state.count)}
            isStarting={state.starting}
            modelPickerProviders={askProviders}
          />
          <Toaster rtl={state.direction === "rtl"} testIDs={{ "toast-1": `${state.id}-toast` }} />
        </>
      ) : null}
    </View>
  );
}
