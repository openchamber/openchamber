import "../../src/host/install";
import { Text, View, mount } from "nsh";

import { createContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import type { TextPart } from "@/lib/opencode/model";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { createPromptLinkChips } from "../../src/chat/prompt-link-chips";

const github = githubLikeDescriptor();
useSourceControlProviderRegistry.setState({ status: "ready", holdsList: true, ordered: [github], byId: new Map([[github.id, github]]) });

const SESSION = "openchamber://session/ses_1";
const ISSUE = "https://github.com/o/r/issues/7";
const CONTEXTS: ContextPartPayload[] = [
  { kind: "session", sessionId: "ses_1", title: "Badge rework" },
  { kind: "repository-issue", provider: "github", number: 7, title: "Pick a model", url: ISSUE },
];
const named = CONTEXTS.map((payload, at) => {
  const part: TextPart = { ...createContextPart(payload), type: "text", id: `c${at}`, sessionID: "s", messageID: "m" };
  return { part, payload };
});

function Prompt(props: { id: string; text: string; contexts: typeof named }) {
  const chipsOf = createPromptLinkChips(() => "/p");
  const chips = () => chipsOf(props.contexts, () => props.text);
  return (
    <View>
      <Text testID={`${props.id}-links`}>{[...(chips()?.sessionLinks ?? []), ...(chips()?.referenceLinks ?? [])].join(" ") || "none"}</Text>
      <Text testID={props.id}>{chips()?.nodes(props.text) ?? props.text}</Text>
    </View>
  );
}

mount(() => (
  <View>
    <Prompt id="both" text={`See ${SESSION}, then ${ISSUE} and openchamber://session/ses_2`} contexts={named} />
    <Prompt id="bare" text={`See ${SESSION} and ${ISSUE}`} contexts={[]} />
  </View>
));
