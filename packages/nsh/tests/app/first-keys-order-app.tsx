import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";

import { setComposerKeyRedirect, takeFirstKeys } from "../../src/app/composer/composer-key-redirect";
import { FirstKeys } from "../../src/desktop/first-keys";
import { createComposerEditing } from "../../src/ui/composer/composer-editing";

// The test host's own field has no caret, it types at the end. This one has one, as the platforms' fields do.
const text = signal(String(host.params.saved ?? ""));
let start = text().length;
let end = start;
const quiet = host.params.quiet === "1";
const late = host.params.late === "1";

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
  setComposerKeyRedirect({ takes: () => false, shows: () => "session", add: () => undefined, replaces: () => undefined, types: editing.typeFirst });
  takeFirstKeys();
  return null;
};

const composer = signal(false);
host.on("composer", () => composer.set(true));

mount(() => (
  <View class="flex-1">
    <FirstKeys />
    <Text>{`field:${text()}|`}</Text>
    {composer() && <Composer />}
  </View>
));
