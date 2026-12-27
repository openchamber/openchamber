import { computed, platform, untracked } from "nsh";
import type { Accessor, ViewRef } from "nsh";

import { nodeIdOfLocation } from "@/lib/locations/location";
import type { ToolPart } from "@/lib/opencode/model";
import { answerSecretRequest, forgetSavedSecret, readSecretRunFields } from "@/lib/secretRequestAnswer";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { chatActionUnavailable } from "../app/connection/action-availability";
import { select } from "../state/bind";
import { ShownToolCard } from "../ui/shown-tool-card";
import { callImages } from "./call-images";
import type { Row } from "./rows";

export function CardRow(props: {
  row: Accessor<Extract<Row, { kind: "card" }>>;
  sessionId: Accessor<string>;
  directory: Accessor<string | null>;
  onWaiting: (card: ViewRef, partId: string) => void;
}) {
  const sessionId = untracked(props.sessionId);
  const part = computed((): ToolPart => ({ ...props.row().part, sessionID: sessionId }));
  const callId = computed(() => part().callID);
  const callWaiting = select(useGlobalBlockingRequestsStore, (state) => state.bySession.get(sessionId)?.pages.some((page) => page.id === callId()) === true);
  const testID = `shown-card-${untracked(props.row).partId}`;
  const margins = () => {
    const { above, below } = props.row();
    return `${above === "card" ? "mt-0" : above === "text" ? "mt-1" : "mt-2"} ${below === "text" ? "mb-1" : "mb-2"}`;
  };
  const secret = {
    testID,
    inChat: true,
    get marginClass() { return margins(); },
    answerSecretRequest,
    readSecretRunFields,
    forgetSavedSecret,
    onPageWaiting: props.onWaiting,
    get directory() { return props.directory() ?? undefined; },
    get remote() { return nodeIdOfLocation(props.directory()) !== null; },
    get offline() { return chatActionUnavailable(); },
    get callWaiting() { return callWaiting(); },
  };

  return (
    <ShownToolCard
      part={part()}
      testID={testID}
      secretRequest={secret}
      secretRun={secret}
      secretForget={secret}
      images={{
        ...callImages,
        get marginClass() { return margins(); },
        get directory() { return props.directory() ?? ""; },
        isMobile: platform.idiom === "phone",
      }}
    />
  );
}
