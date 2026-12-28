import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import type { InputRef, ViewRef } from "nsh";

import { createChatDraftIdentity, writeChatDraft } from "@/lib/chatDraftPersistence";

import { setComposerKeyRedirect, takeFirstKeys } from "../../src/app/composer/composer-key-redirect";
import { followShownDraft } from "../../src/app/composer/shown-draft";
import { createLiveDrafts } from "../../src/chat/live-drafts";
import { FirstKeys, RestOfWindow } from "../../src/desktop/first-keys";
import { setFocused } from "../../src/host/focus";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import type { ComposerApi } from "../../src/ui/composer/Composer";
import { createComposerEditing } from "../../src/ui/composer/composer-editing";

// The test host's own field has no caret, it types at the end. This one has one, as the platforms' fields do.
const text = signal(String(host.params.saved ?? ""));
let end = text().length;
let start = host.params.selected === "1" ? 0 : end;
const quiet = host.params.quiet === "1";
const late = host.params.late === "1";

const DIRECTORY = "/work/app";
const drafts = createLiveDrafts();
const chat = signal("ses_first");
host.on("chat", (saved) => {
  writeChatDraft(createChatDraftIdentity(getRuntimeKey(), DIRECTORY, "ses_second"), String(saved), []);
  chat.set("ses_second");
});

const Composer = () => {
  const editing = createComposerEditing({ initialText: text() });
  const tell = () => {
    editing.draft.set(text());
    editing.settleWritten(text());
    editing.moveSelection({ start, end });
    editing.programmatic = false;
    editing.hearChange();
  };
  const insert = (typed: string) => {
    text.set(text().slice(0, start) + typed + text().slice(end));
    start += typed.length;
    end = start;
  };
  const field: Pick<InputRef, "focus" | "blur" | "setSelection" | "insertText" | "commitComposition"> = {
    focus: () => undefined,
    blur: () => undefined,
    commitComposition: () => undefined,
    setSelection: (from: number, to = from) => {
      start = Math.min(from, text().length);
      end = Math.min(to, text().length);
    },
    insertText: (typed) => {
      insert(typed);
      if (!late) queueMicrotask(tell);
    },
  };
  // SAFETY: the composer's editing calls only the methods of `field`.
  editing.input = field as InputRef;
  host.on("type", (typed) => {
    insert(String(typed));
    if (!quiet) tell();
  });
  const load = (loaded: string, selected: boolean) => {
    editing.forgetFirstTyped();
    text.set(loaded);
    end = loaded.length;
    start = selected ? 0 : end;
    tell();
  };
  if (host.params.chats === "1") {
    const shown: Pick<ComposerApi, "text" | "resetDraft"> = { text, resetDraft: () => load("", false) };
    // SAFETY: following the shown draft calls only the methods of `shown`.
    const api = shown as ComposerApi;
    followShownDraft({
      drafts, composer: () => api, key: chat, session: chat, startText: null,
      newChat: () => false, draftId: () => null, directory: () => DIRECTORY, btw: () => false,
      onOtherDraft: () => undefined, onShown: () => undefined,
      show: (id, selected = false) => load(drafts.draft(id).text, selected),
    });
  }
  setComposerKeyRedirect({ takes: () => false, shows: () => "session", add: () => undefined, replaces: () => undefined, types: editing.typeFirst });
  takeFirstKeys();
  return <Text>composer|</Text>;
};

let area: ViewRef | undefined;
host.on("focus-arrives", () => area?.focus());
host.on("focus-told", () => setFocused({ kind: "textarea", blur: () => undefined, messageField: true }));

const composer = signal(false);
host.on("composer", () => composer.set(true));

mount(() => (
  <View class="flex-1">
    <FirstKeys />
    <RestOfWindow>{() => <>
      <View testID="plain" class="h-8 w-40" />
      <View ref={(node: ViewRef) => { area = node; }} focusable class="h-8 w-40" />
      <Text>{`field:${text()}|`}</Text>
      {composer() && <Composer />}
    </>}</RestOfWindow>
  </View>
));
