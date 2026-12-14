import { append, component, element, insert, prop } from "nsh:rt";
import { cleanup, host, mount, signal } from "nsh";
import { Window } from "nsh/desktop";
import { PartText, Transcript } from "openchamber-native";

const startLabel = "Start code stream";
const endLabel = "Replay complete";

function Probe() {
  const directory = host.params.fixtures;
  Transcript.openFixture(directory);
  const started = signal(false);
  const finished = signal(false);
  let busy = false;
  const stop = Transcript.subscribe((changes) => {
    if (!started()) return;
    for (const change of changes) {
      if (change.kind !== "busy") continue;
      if (change.busy) busy = true;
      if (change.busy === false && busy) {
        const part = Transcript.messages()[0]?.parts.find(({ id }) => id === "code");
        if (part && !part.live) finished.set(true);
      }
    }
  });
  cleanup(stop);

  const content = element("view");
  prop(content, "class", "flex-1 bg-background p-4");
  const start = element("text");
  prop(start, "testID", "probe-start");
  prop(start, "onPress", () => {
    if (started()) return;
    started.set(true);
    Transcript.startStream(directory);
  });
  insert(start, startLabel);
  append(content, start);
  const status = element("text");
  insert(status, () => finished() ? endLabel : started() ? "Replaying" : "Ready");
  append(content, status);
  const scroll = element("scroll");
  prop(scroll, "class", "flex-1");
  insert(scroll, () => component(PartText, { partId: "code" }));
  append(content, scroll);
  return content;
}

mount(() => component(Window, {
  id: "main",
  title: "Code stream probe",
  defaultSize: { width: 900, height: 720 },
  children: () => component(Probe, {}),
}));
