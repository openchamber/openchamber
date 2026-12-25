import { Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

function untilErrors(source: EventSource, seen: string[], count: number): Promise<void> {
  let errors = 0;
  return new Promise((resolve) => {
    source.onerror = () => {
      seen.push(`error ${source.readyState}`);
      errors += 1;
      if (errors < count) return;
      source.close();
      resolve();
    };
  });
}

async function readAll(response: Response): Promise<string> {
  if (!response.body) return "no body";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
  }
}

async function exercise() {
  Object.defineProperty(globalThis, "location", { value: { origin: "http://nsh.invalid", href: "http://nsh.invalid/" }, configurable: true });

  const seen: string[] = [];
  const source = new EventSource("/api/openchamber/events?control=1");
  source.onopen = () => seen.push(`open ${source.readyState}`);
  source.onmessage = (event) => seen.push(`message ${event.data} ${event.lastEventId} ${event.origin}`);
  source.addEventListener("ping", (event) => {
    if (event instanceof MessageEvent) seen.push(`ping ${JSON.stringify(event.data)} ${event.lastEventId}`);
  });
  await untilErrors(source, seen, 2);
  await Storage.setItem("events", JSON.stringify(seen));

  const streamed = await fetch("/api/openchamber/events", { headers: { accept: "text/event-stream", "x-opencode-directory": "/repo" } });
  await Storage.setItem("fetched", `${streamed.status} ${streamed.headers.get("content-type")} ${JSON.stringify(await readAll(streamed))}`);

  const refused = await fetch("/api/openchamber/events", { headers: { accept: "text/event-stream" } });
  await Storage.setItem("refused", `${refused.status} ${refused.body === null}`);

  const failed: string[] = [];
  const failing = new EventSource("/api/openchamber/events");
  await untilErrors(failing, failed, 1);
  await Storage.setItem("failed", JSON.stringify(failed));

  await fetch("/api/openchamber/sessions/ses_1/tool-events?browser=1&control=1", { headers: { accept: "text/event-stream" } });

  await Storage.setItem("constants", `${EventSource.CONNECTING} ${EventSource.OPEN} ${EventSource.CLOSED} ${source.readyState}`);
  await Storage.setItem("done", "yes");
}

function EventSourceApp() {
  void exercise();
  return (
    <View testID="fixture">
      <Text>event source</Text>
    </View>
  );
}

mount(EventSourceApp);
