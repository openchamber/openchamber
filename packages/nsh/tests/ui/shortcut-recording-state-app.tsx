import { host, mount, Text } from "nsh";

import { emptyRecording, updateShortcutRecordingState } from "../../src/ui/shortcut-recording-state";

Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: host.params.userAgent } });

const record = (held: { metaKey?: boolean; ctrlKey?: boolean }) =>
  updateShortcutRecordingState(emptyRecording, {
    key: "n", code: "KeyN", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, repeat: false, ...held,
  }, "keydown").chords.join(" ");

mount(() => <Text testID="recorded">{`${record({ metaKey: true })} | ${record({ ctrlKey: true })}`}</Text>);
