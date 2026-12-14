import { host, platform, signal, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { setLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PlanView, type PlanDocument } from "../../src/ui/plan-view";
import { planTarget, planViewCase, planViewStates } from "../../src/ui/plan-view.states";
import { probe } from "../probe";

function fixture(caseId: string) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = planViewCase(caseId);
  const target = planTarget(state);
  if (state.rtl) void setLocale("ar");
  useUIStore.setState({ isMobile: state.mobile ?? false });
  const snapshot = (raw: string): PlanDocument => ({ status: "ready", key: "fixture:A", path: null, raw });
  const document = signal<PlanDocument | null>(state.status === "ready"
    ? snapshot(state.raw) : state.status === "error"
      ? { status: "error", error: "Fixture load failed" }
      : state.status === "loading" ? { status: "loading" } : null);
  const speaking = signal(state.tts === "playing");
  const updates = [
    "# Plan A\n\nAgent edit",
    "# Plan A\n\n- [x] Agent edit",
    "# Plan A\n\nAgent edit",
    "# Plan A\n\nSecond agent edit",
  ];
  let updated = 0;
  let editor: EditorRef | undefined;

  return (
    <View testID="fixture" class="self-start" style={{ width: state.width ?? 460, height: 426, direction: state.rtl ? "rtl" : "ltr" }}>
      <PlanView
        testID={state.id}
        savedProjectPlan={state.status === "none" ? null : target}
        document={document()}
        parsePlanMarkdown={(raw, fallback) => {
          const [heading = "", ...body] = raw.split("\n");
          return { title: heading.replace(/^#\s+/, "").trim() || fallback, body: body.join("\n").trim() };
        }}
        defaultMode={state.mode}
        canCreateWorktree={state.git}
        parallelRunOff={state.mobile}
        isManagedChatPlan={state.managed}
        progress={state.progress}
        inPanelHeader={state.mobile}
        onEditorReady={(view) => { editor = view; }}
        onEditorDestroy={() => { editor = undefined; }}
        onRegisterOpenPlan={(_target, controller) => {
          controller.setHeld(state.held ?? false);
          return () => {};
        }}
        savePlan={async (plan, text) => {
          probe(`save:${plan.projectRef.id}:${plan.planId}:${JSON.stringify(text)}`)();
          if (state.saveFails) throw new Error("Fixture save failed");
        }}
        onNavigatedToChat={probe("navigate")}
        confirmPlanSend={async (request) => {
          const { routeToChat, ...values } = request;
          probe(`send:${JSON.stringify(values)}`)();
          routeToChat();
          return true;
        }}
        runOnSeveralModels={({ routeToChat, ...request }) => {
          probe(`parallel:${JSON.stringify(request)}`)();
          routeToChat();
        }}
        showMessageTTSButtons={Boolean(state.tts)}
        isTTSPlaying={speaking()}
        playTTS={(raw) => {
          probe(`speak:${JSON.stringify(raw)}`)();
          speaking.set(true);
        }}
        stopTTS={() => {
          probe("stop-speaking")();
          speaking.set(false);
        }}
      />
      {host.params.interactive === "true" ? (
        <View class="flex-row gap-2">
          <Button testID="agent-edit" label="Agent edit" onPress={() => {
            const raw = updates[updated++];
            if (raw) document.set(snapshot(raw));
          }} />
          <Button testID="editor-write" label="Type into editor" onPress={() => {
            editor?.focus();
            editor?.run("moveDocumentEnd");
            editor?.insert("\nMine");
          }} />
          <Button testID="editor-read" label="Read editor" onPress={() => { void editor?.value().then((text) => probe(`editor:${JSON.stringify(text)}`)()); }} />
        </View>
      ) : null}
    </View>
  );
}

export function PlanViewFixture() {
  return fixture(String(host.params.case ?? ""));
}

export const planViewVariants = planViewStates.slice(1).map(({ id }) => (
  [`plan-view-${id}`, () => fixture(id)] as const
));
