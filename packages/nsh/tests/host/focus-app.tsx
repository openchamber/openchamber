import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";
import { Window } from "nsh/desktop";

import { redirectKeyToComposer, setComposerKeyRedirect } from "../../src/app/composer/composer-key-redirect";
import { typedKey } from "../../src/lib/typing-keys";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { Input } from "../../src/ui/input/input";
import { NoteEditor } from "../../src/ui/note-editor";
import { Textarea } from "../../src/ui/textarea";

const kind = String(host.params.kind);
const ownWindow = host.params.panel === "true";
const typed = signal("");
setComposerKeyRedirect({ takes: () => { typed.set(`${typed()}s`); return true; }, wants: () => true, shows: () => "session", add: () => undefined, replaces: () => undefined });
host.on("late-letter", () => redirectKeyToComposer(typedKey("s", false)));
host.on("main-window", () => Window.get("main")?.focus());

let field: { focus(): void } | undefined;
let elsewhere: ViewRef | undefined;
const keep = (next: { focus(): void }) => { field = next; };
host.on("focus-field", () => field?.focus());
host.on("leave-field", () => elsewhere?.focus());

const ignore = () => undefined;
const fields = new Map([
  ["file", () => <CodeMirrorEditor label="File" value="text" onChange={ignore} class="h-24" onViewReady={keep} />],
  ["note", () => <NoteEditor testID="note" ariaLabel="Note" value="text" maxLength={100} onChange={ignore} onBlur={ignore} />],
  ["find", () => <Input inputRef={keep} value="text" onChange={ignore} />],
  ["comment", () => <Textarea fieldRef={keep} value="text" onChange={ignore} />],
]);
const Field = () => (
  <View style={{ width: 300, height: 100 }}>
    {fields.get(kind)?.()}
    <View ref={(next) => { elsewhere = next; }} focusable style={{ width: 40, height: 20 }} />
  </View>
);

mount(() => (
  <>
    <Window id="main" title="Main">
      <Text>{`typed:${typed()}`}</Text>
      {ownWindow ? null : <Field />}
    </Window>
    {ownWindow ? <Window id="panel" title="Panel"><Field /></Window> : null}
  </>
));
