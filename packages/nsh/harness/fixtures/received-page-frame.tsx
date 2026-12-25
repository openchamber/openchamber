import { cleanup, colorScheme, computed, effect, host, platform, signal, Storage, untracked, View } from "nsh";
import { z } from "zod";
import type { JsonValue } from "@/lib/opencode/model";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ReceivedPageFrame } from "../../src/ui/received-page-frame";
import type { ReceivedPageSurfaceProps } from "../../src/ui/received-page-frame";
import { answeredPage, pick, receivedPageFrameStates } from "../../src/ui/received-page-frame.states";
import type { ReceivedPageFrameState } from "../../src/ui/received-page-frame.states";
import { probe } from "../probe";

function PageCase({ state }: { state: ReceivedPageFrameState }) {
  const { id, width, height, direction, props } = state;
  const answer = signal(props.answer);
  let receive: ((raw: string) => void) | undefined;
  let finish: ((error?: Error) => void) | undefined;
  const messages: unknown[] = [];
  const requests: unknown[] = [];
  const submit = (data: JsonValue) => receive?.(JSON.stringify({ token: "shell", ...z.record(z.string(), z.json()).catch({}).parse(data) }));
  const json = z.json();
  cleanup(host.on(`${id}:message`, (data) => {
    const parsed = json.safeParse(data);
    if (parsed.success) submit(parsed.data);
  }));
  cleanup(host.on(`${id}:answer`, (data) => {
    const parsed = json.safeParse(data);
    if (parsed.success) answer.set(parsed.data);
  }));
  cleanup(host.on(`${id}:finish`, (data) => {
    const parsed = z.string().safeParse(data);
    finish?.(parsed.success ? new Error(parsed.data) : undefined);
  }));

  const Surface = (surface: ReceivedPageSurfaceProps) => {
    let first = true;
    const html = computed(() => surface.html);
    effect(() => {
      if (!html()) return;
      untracked(() => {
        receive = surface.onMessage;
        surface.onLoad((raw) => {
          messages.push(JSON.parse(raw));
          void Storage.setItem(`${id}:messages`, JSON.stringify(messages));
        });
        if (first && state.draft) submit(state.draft);
        first = false;
      });
    });
    return <View testID={surface.testID} accessibilityLabel={surface.title} class="min-h-0 w-full flex-1" />;
  };

  const answered = probe(`answered:${id}`);
  return (
    <View class="shrink-0" style={{ width, direction }}>
      {state.driver ? (
        <View class="flex-row gap-1.5">
          <Button testID={`${id}-unverified`} label={t("chat.sharedPage.confirm.send")} size="sm" onPress={() => submit({ ...pick, verified: false })} />
          <Button testID={`${id}-verified`} label={t("chat.sharedPage.draft.send")} size="sm" onPress={() => submit(pick)} />
        </View>
      ) : null}
      <View testID={`${id}-frame`} style={{ width, height }}>
        <ReceivedPageFrame
          {...props}
          testID={id}
          answer={answer()}
          takesAnswer={props.takesAnswer && answer() === null}
          surface={Surface}
          shell={{
            html: `<meta name="color-scheme" content="${colorScheme()}">`,
            token: "shell",
            page: props.html,
            locked: answer() === null ? "" : `<script type="application/json" id="oc-share-answer">${JSON.stringify(answer())}</script>`,
            hostSource: "openchamber-share-host",
          }}
          answerReceivedPage={host.params.withoutApi === "true" ? undefined : async (receivedId, payload) => {
            requests.push({ receivedId, ...payload });
            void Storage.setItem(`${id}:requests`, JSON.stringify(requests));
            if (props.receivedId === "form") {
              await new Promise<void>((resolve, reject) => {
                finish = (error) => { finish = undefined; if (error) reject(error); else resolve(); };
              });
            }
            return answeredPage(state, payload);
          }}
          onAnswered={(page) => {
            answered();
            void Storage.setItem(`${id}:answered`, JSON.stringify(page));
          }}
        />
      </View>
    </View>
  );
}

export function ReceivedPageFrameFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(host.params.frameLocale !== "ar");
  if (!ready()) void showLocale("ar").then(() => ready.set(true));
  const states = receivedPageFrameStates.filter(({ id }) => !host.params.frameCase || id === host.params.frameCase);
  return (
    <View testID="fixture" style={{ direction: "ltr" }} class="w-[1224px] shrink-0 flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? states.map((state) => <PageCase state={state} />) : null}
    </View>
  );
}
