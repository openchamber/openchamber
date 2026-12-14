import { useLayoutEffect, useState } from "react";

import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { MobilePillComposer } from "@/components/chat/composer/ui/MobilePillComposer";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { SyncProvider } from "@/sync/sync-context";

import { MOBILE_PILL_CLASSES, MOBILE_PILL_PARAMS, mobilePillComposerStates } from "../../../src/ui/mobile-pill-composer.states";
import { Tag, Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const followUp = params.get(MOBILE_PILL_PARAMS.followUp) === "steer" ? "steer" : "queue";
const offline = params.get(MOBILE_PILL_PARAMS.offline) === "true";

const noop = () => undefined;

const tagParts = (root: HTMLElement) => {
  for (const { id } of mobilePillComposerStates) {
    const composer = root.querySelector(`[data-testid="${id}"]`);
    if (!composer) continue;
    composer.querySelector('[data-mobile-composer-pill="true"]')?.setAttribute("data-testid", `${id}-pill`);
    composer.querySelector('[data-composer-morph-prompt="true"]')?.setAttribute("data-testid", `${id}-prompt`);
    composer.querySelector('[aria-label="Start dictation"]')?.setAttribute("data-testid", `${id}-dictation`);
    const discs = Array.from(composer.querySelectorAll(".oc-action-disc"));
    for (const disc of discs) {
      const button = disc.closest("button");
      const isStop = button?.querySelector("svg use")?.getAttribute("href")?.includes("stop") ?? false;
      disc.setAttribute("data-testid", `${id}-${isStop ? "stop" : "send"}-disc`);
    }
  }
};

export function MobilePillComposerFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useConfigStore.setState({ dictationEnabled: true });
    useMessageQueueStore.setState({ followUpBehavior: followUp });
    useConnectionRecoveryStore.setState({ actionsUnavailable: offline });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <SyncProvider sdk={opencodeClient.getSdkClient()} directory="/workspace/openchamber">
    <ThemeSystemProvider>
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobilePillComposerStates.map(({ id, width, direction, message, sessionId, newSessionDraftOpen, canAbort, canQueueFollowUp, rows }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <MobilePillComposer
                message={message}
                sessionId={sessionId}
                newSessionDraftOpen={newSessionDraftOpen}
                hasContent={message.trim().length > 0}
                isVSCode={false}
                canAbort={canAbort}
                canQueueFollowUp={canQueueFollowUp ?? canAbort}
                {...MOBILE_PILL_CLASSES.react}
                topRow={rows ? <div data-testid={`${id}-top-row`} className="flex h-8 items-center px-4 typography-micro text-muted-foreground">Goal: ship the fix</div> : undefined}
                bottomRow={rows ? <div data-testid={`${id}-bottom-row`} className="h-6" /> : undefined}
                onExpand={noop}
                onPrimaryAction={noop}
                onPickLocalFiles={noop}
                onOpenGitHubPicker={noop}
                onOpenAttachSheet={noop}
                onStartDictation={noop}
                onAbort={noop}
              />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
    </ThemeSystemProvider>
    </SyncProvider>
  );
}
