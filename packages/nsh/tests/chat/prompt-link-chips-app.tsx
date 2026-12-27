import "../../src/host/install";
import { Text, View, mount, signal } from "nsh";
import type { PartShell } from "openchamber-native";

import { createContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import type { TextPart } from "@/lib/opencode/model";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { useSkillsStore } from "@/stores/useSkillsStore";
import { ChatPartText } from "../../src/chat/part-text";
import { createPromptLinkChips } from "../../src/chat/prompt-link-chips";
import { setChatTextScale } from "../../src/ui/root-size";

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

const file: PartShell = { id: "f0", messageId: "m", kind: "file", target: "notes.md", mime: "text/markdown", url: "file:///p/notes.md", additions: 0, deletions: 0, hasDiff: false, hasUiBlock: false, size: 0, live: false };
useSkillsStore.setState({ skills: [{ id: "review", name: "review", path: "/skills/review/SKILL.md", scope: "user", source: "opencode" }] });

function Prompt(props: { id: string; text: string; contexts: typeof named; files?: PartShell[]; folded?: boolean }) {
  const chipsOf = createPromptLinkChips(() => "/p");
  const chips = () => chipsOf(props.contexts, () => props.text, () => props.files ?? []);
  return (
    <View>
      <Text testID={`${props.id}-links`}>{[...chips().sessionLinks, ...chips().referenceLinks].join(" ") || "none"}</Text>
      <View testID={props.id}>
        <ChatPartText partId="" variant="user" pending={{ text: props.text, files: (props.files ?? []).map(({ target }) => target ?? "") }} folded={props.folded} linkChips={chips()} />
      </View>
    </View>
  );
}

const lateFiles = signal<PartShell[]>([{ ...file, url: null }]);
const pasted: PartShell = { ...file, url: null, size: 6 };
const covering = signal<string[]>([]);

function LateFile() {
  const chips = createPromptLinkChips(() => "/p")([], () => "Read [notes.md]", lateFiles);
  const shown = {
    add: (name: string) => {
      covering.update((names) => [...names, name]);
      return () => covering.update((names) => names.filter((other) => other !== name));
    },
  };
  return (
    <View>
      <Text testID="covering">{covering().join(" ") || "none"}</Text>
      <View testID="pasted-arrives" onPress={() => lateFiles.set([pasted])}><Text>Pasted file arrives</Text></View>
      <View testID="file-arrives" onPress={() => lateFiles.set([file])}><Text>File arrives</Text></View>
      <ChatPartText partId="" variant="user" pending={{ text: "Read [notes.md]", files: ["notes.md"] }} linkChips={{ ...chips, chip: (href) => chips.chip(href, shown) }} />
    </View>
  );
}

mount(() => (
  <View>
    <Text testID="chat-200" onPress={() => setChatTextScale(2)}>chat 200</Text>
    <LateFile />
    <Prompt id="both" text={`See ${SESSION}, then ${ISSUE} and openchamber://session/ses_2`} contexts={named} />
    <Prompt id="bare" text={`See ${SESSION} and ${ISSUE}`} contexts={[]} />
    <Prompt id="lines" text={"first line\nsecond line\n\nfourth line"} contexts={[]} />
    <Prompt id="folded" text={"first line\nsecond line\n\nfourth line"} contexts={[]} folded />
    <Prompt id="named" text={"Run $review, then read [notes.md]\nand [other.md] with $unknown"} contexts={[]} files={[file]} />
  </View>
));
